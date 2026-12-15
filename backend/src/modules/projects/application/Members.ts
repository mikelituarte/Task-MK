import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';

import { LastOwnerError, MemberNotFoundError } from '#src/modules/projects/domain/errors.js';
import type { ProjectRepository } from '#src/modules/projects/domain/ports.js';
import type { Project, ProjectMember, ProjectRole } from '#src/modules/projects/domain/Project.js';

import type { ProjectAccess, ProjectAccessGuard } from '#src/modules/projects/application/ProjectAccessGuard.js';
import type { ProjectPresenter, ProjectView } from '#src/modules/projects/application/ProjectPresenter.js';

/**
 * Gestión de miembros (plan-backend F6, tarea 7). Cada cambio es un único `updateOne`
 * condicional que comprueba en el filtro que queda al menos un `owner` (§4.5). Si no afecta a
 * ningún documento, se relee con el actor para dar la causa (404, 403, 422); si la relectura no
 * explica el fallo (una carrera ya resuelta), se reintenta un número acotado de veces.
 */
const ATTEMPTS = 3;

const ownerCount = (project: Project): number => project.members.filter((member) => member.role === 'owner').length;

/** Quitar o degradar a `member` dejaría el proyecto sin `owner`. */
const isLastOwner = (project: Project, member: ProjectMember): boolean =>
  member.role === 'owner' && ownerCount(project) <= 1;

export interface MemberUseCaseDependencies {
  projects: ProjectRepository;
  guard: ProjectAccessGuard;
  presenter: ProjectPresenter;
  events: SecurityEventLogger;
  clock: Clock;
}

const targetOf = (access: ProjectAccess, userId: Id): ProjectMember => {
  const member = access.project.members.find((candidate) => candidate.userId === userId);
  if (member === undefined) {
    throw new MemberNotFoundError();
  }
  return member;
};

export interface ChangeMemberRoleInput {
  actorId: Id;
  projectId: Id;
  userId: Id;
  role: ProjectRole;
  audit: AuditContext;
}

/**
 * Orden: pertenencia (404) → `owner` (403) → objetivo (404 `MEMBER_NOT_FOUND`) → archivado
 * (422) → mismo rol (200 sin cambios ni evento) → último `owner` (422). Un `owner` puede
 * degradarse a sí mismo si hay otro.
 */
export class ChangeMemberRole {
  constructor(private readonly deps: MemberUseCaseDependencies) {}

  async execute(input: ChangeMemberRoleInput): Promise<ProjectView> {
    const { guard } = this.deps;
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const access = await guard.loadForMember(input.projectId, input.actorId);
      guard.requireOwner(access, input.actorId, input.audit);
      const target = targetOf(access, input.userId);
      guard.requireWritable(access);
      if (target.role === input.role) {
        return this.deps.presenter.presentOne(access.project, input.actorId);
      }
      if (input.role === 'member' && isLastOwner(access.project, target)) {
        throw new LastOwnerError();
      }
      const updated = await this.deps.projects.changeMemberRole(
        access.project.id,
        input.actorId,
        input.userId,
        input.role,
        this.deps.clock.now(),
      );
      if (updated !== null) {
        this.deps.events.log({
          event: 'project.member.role_changed',
          userId: input.actorId,
          ...input.audit,
          result: 'success',
          details: { projectId: updated.id, targetUserId: input.userId, role: input.role },
        });
        return this.deps.presenter.presentOne(updated, input.actorId);
      }
    }
    // Carreras persistentes: fallo seguro, sin cambios.
    throw new LastOwnerError();
  }
}

export interface RemoveMemberInput {
  actorId: Id;
  projectId: Id;
  userId: Id;
  audit: AuditContext;
}

/**
 * Quitar (`owner`), permitido en archivados. Con el propio `userId`, se trata como abandonar
 * (evento `project.member.left`) después de comprobar el rol (decisión de BE-F6).
 */
export class RemoveMember {
  constructor(private readonly deps: MemberUseCaseDependencies) {}

  async execute(input: RemoveMemberInput): Promise<void> {
    const { guard } = this.deps;
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const access = await guard.loadForMember(input.projectId, input.actorId);
      guard.requireOwner(access, input.actorId, input.audit);
      if (isLastOwner(access.project, targetOf(access, input.userId))) {
        throw new LastOwnerError();
      }
      if (
        await this.deps.projects.removeMember(access.project.id, input.actorId, input.userId, this.deps.clock.now())
      ) {
        const self = input.userId === input.actorId;
        this.deps.events.log({
          event: self ? 'project.member.left' : 'project.member.removed',
          userId: input.actorId,
          ...input.audit,
          result: 'success',
          details: self
            ? { projectId: access.project.id }
            : { projectId: access.project.id, targetUserId: input.userId },
        });
        return;
      }
    }
    throw new LastOwnerError();
  }
}

export interface LeaveProjectInput {
  actorId: Id;
  projectId: Id;
  audit: AuditContext;
}

/** Abandonar (cualquier miembro), permitido en archivados. El último `owner` no puede: 422. */
export class LeaveProject {
  constructor(private readonly deps: MemberUseCaseDependencies) {}

  async execute(input: LeaveProjectInput): Promise<void> {
    const { guard } = this.deps;
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const access = await guard.loadForMember(input.projectId, input.actorId);
      if (isLastOwner(access.project, targetOf(access, input.actorId))) {
        throw new LastOwnerError();
      }
      if (
        await this.deps.projects.removeMember(access.project.id, input.actorId, input.actorId, this.deps.clock.now())
      ) {
        this.deps.events.log({
          event: 'project.member.left',
          userId: input.actorId,
          ...input.audit,
          result: 'success',
          details: { projectId: access.project.id },
        });
        return;
      }
    }
    throw new LastOwnerError();
  }
}
