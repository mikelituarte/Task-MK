import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Id, PageRequest, Paginated } from '#src/shared/domain/types.js';

import { InvitationNotFoundError } from '#src/modules/projects/domain/errors.js';
import type { InvitationRepository } from '#src/modules/projects/domain/ports.js';
import type { ProjectInvitation } from '#src/modules/projects/domain/ProjectInvitation.js';

import type { ProjectAccessGuard } from '#src/modules/projects/application/ProjectAccessGuard.js';

export interface ProjectInvitationsDependencies {
  guard: ProjectAccessGuard;
  invitations: InvitationRepository;
  events: SecurityEventLogger;
  clock: Clock;
}

export interface ListProjectInvitationsInput {
  actorId: Id;
  projectId: Id;
  page: PageRequest;
  audit: AuditContext;
}

/**
 * Invitaciones vigentes del proyecto (plan-backend F6, tarea 3), solo `owner`. Sin histórico
 * (decisión de BE-F6): el único índice por proyecto es parcial `pending`, y el TTL lo borra.
 */
export class ListProjectInvitations {
  constructor(private readonly deps: ProjectInvitationsDependencies) {}

  async execute(input: ListProjectInvitationsInput): Promise<Paginated<ProjectInvitation>> {
    const { guard } = this.deps;
    const access = await guard.loadForMember(input.projectId, input.actorId);
    guard.requireOwner(access, input.actorId, input.audit);
    const { items, total } = await this.deps.invitations.listOpenForProject(
      access.project.id,
      this.deps.clock.now(),
      input.page,
    );
    return { data: items, meta: { page: input.page.page, pageSize: input.page.pageSize, total } };
  }
}

export interface CancelInvitationInput {
  actorId: Id;
  projectId: Id;
  invitationId: Id;
  audit: AuditContext;
}

/**
 * Cancelar (plan-backend F6, tarea 3), solo `owner`, también en un proyecto archivado (D-10).
 * La invitación se busca dentro del proyecto ya cargado por el guard. Una invitación de otro
 * proyecto, o que ya no está vigente, da 404 `INVITATION_NOT_FOUND` (decisión de BE-F6).
 */
export class CancelInvitation {
  constructor(private readonly deps: ProjectInvitationsDependencies) {}

  async execute(input: CancelInvitationInput): Promise<void> {
    const { guard } = this.deps;
    const access = await guard.loadForMember(input.projectId, input.actorId);
    guard.requireOwner(access, input.actorId, input.audit);
    const cancelled = await this.deps.invitations.cancelOpen(
      input.invitationId,
      access.project.id,
      this.deps.clock.now(),
    );
    if (cancelled === null) {
      throw new InvitationNotFoundError();
    }
    this.deps.events.log({
      event: 'project.invitation.cancelled',
      userId: input.actorId,
      ...input.audit,
      result: 'success',
      details: { projectId: access.project.id, invitationId: cancelled.id },
    });
  }
}
