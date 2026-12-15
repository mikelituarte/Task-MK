import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Id, PageRequest, Paginated } from '#src/shared/domain/types.js';

import {
  InvitationNotFoundError,
  MemberQuotaExceededError,
  ProjectArchivedError,
} from '#src/modules/projects/domain/errors.js';
import type { InvitationRepository, ProjectRepository, UserDirectory } from '#src/modules/projects/domain/ports.js';
import { MEMBER_QUOTA, type InviteeInvitation } from '#src/modules/projects/domain/ProjectInvitation.js';

import {
  UNKNOWN_MEMBER_NAME,
  type ProjectPresenter,
  type ProjectView,
} from '#src/modules/projects/application/ProjectPresenter.js';

/** Email del actor, siempre desde el directorio (nunca del body ni de la query). */
const actorEmail = async (directory: UserDirectory, actorId: Id): Promise<string | null> =>
  (await directory.findByIds([actorId])).find((user) => user.id === actorId)?.email ?? null;

export interface MyInvitationView {
  invitation: InviteeInvitation;
  invitedByName: string;
}

export interface ListMyInvitationsDependencies {
  invitations: InvitationRepository;
  directory: UserDirectory;
  clock: Clock;
}

export interface ListMyInvitationsInput {
  actorId: Id;
  page: PageRequest;
}

/**
 * Invitaciones vigentes del actor (plan-backend F6, tarea 4; `plan-frontend` D-18). Por petición:
 * una consulta al directorio por el email del actor, la de invitaciones (con una a `projects`
 * acotada a sus `projectId`) y una al directorio por lote para `invitedByName`.
 */
export class ListMyInvitations {
  constructor(private readonly deps: ListMyInvitationsDependencies) {}

  async execute(input: ListMyInvitationsInput): Promise<Paginated<MyInvitationView>> {
    const meta = { page: input.page.page, pageSize: input.page.pageSize };
    const email = await actorEmail(this.deps.directory, input.actorId);
    if (email === null) {
      return { data: [], meta: { ...meta, total: 0 } };
    }
    const { items, total } = await this.deps.invitations.listOpenForInvitee(email, this.deps.clock.now(), input.page);
    const inviterIds = [...new Set(items.map((invitation) => invitation.invitedBy))];
    const names = new Map<Id, string>();
    if (inviterIds.length > 0) {
      for (const user of await this.deps.directory.findByIds(inviterIds)) {
        names.set(user.id, user.name);
      }
    }
    return {
      data: items.map((invitation) => ({
        invitation,
        invitedByName: names.get(invitation.invitedBy) ?? UNKNOWN_MEMBER_NAME,
      })),
      meta: { ...meta, total },
    };
  }
}

export interface RespondInvitationDependencies {
  invitations: InvitationRepository;
  projects: ProjectRepository;
  directory: UserDirectory;
  presenter: ProjectPresenter;
  events: SecurityEventLogger;
  clock: Clock;
  /** Miembros por proyecto; por defecto 100. */
  memberQuota?: number;
}

export interface RespondInvitationInput {
  actorId: Id;
  invitationId: Id;
  audit: AuditContext;
}

/**
 * Aceptar (plan-backend F6, tarea 5) con la secuencia de §4.5:
 * 1. `updateOne` condicional sobre `projects` (no archivado, aún no miembro, cuota en el filtro);
 * 2. marcar la invitación como `accepted`.
 * Si el paso 2 falla tras el 1, repetir encuentra al usuario ya presente y completa el 2. Con el
 * proyecto archivado o la cuota llena, 422 y la invitación sigue `pending` (D-10). La cuota de
 * 50 proyectos no se comprueba (D-25). Otro usuario o una invitación no vigente: 404.
 */
export class AcceptInvitation {
  private readonly quota: number;

  constructor(private readonly deps: RespondInvitationDependencies) {
    this.quota = deps.memberQuota ?? MEMBER_QUOTA;
  }

  async execute(input: RespondInvitationInput): Promise<ProjectView> {
    const { invitations, clock } = this.deps;
    const email = await actorEmail(this.deps.directory, input.actorId);
    const invitation =
      email === null ? null : await invitations.findOpenForInvitee(input.invitationId, email, clock.now());
    if (email === null || invitation === null) {
      throw new InvitationNotFoundError();
    }
    const joined = await this.deps.projects.joinFromInvitation(
      invitation.projectId,
      input.actorId,
      invitation.role,
      this.quota,
      clock.now(),
    );
    switch (joined.outcome) {
      case 'archived':
        throw new ProjectArchivedError();
      case 'quota':
        throw new MemberQuotaExceededError();
      case 'not-found':
        throw new InvitationNotFoundError();
      default:
        break;
    }
    // Paso 2. Si otra aceptación simultánea ya lo ha marcado, el resultado es el mismo.
    const accepted = await invitations.respond(invitation.id, email, 'accepted', clock.now());
    if (accepted !== null) {
      this.deps.events.log({
        event: 'project.invitation.accepted',
        userId: input.actorId,
        ...input.audit,
        result: 'success',
        details: { projectId: invitation.projectId, invitationId: invitation.id, role: invitation.role },
      });
    }
    return this.deps.presenter.presentOne(joined.project, input.actorId);
  }
}

/** Rechazar (plan-backend F6, tarea 6): 204, también con el proyecto archivado (D-10). */
export class DeclineInvitation {
  constructor(
    private readonly deps: Pick<RespondInvitationDependencies, 'invitations' | 'directory' | 'events' | 'clock'>,
  ) {}

  async execute(input: RespondInvitationInput): Promise<void> {
    const email = await actorEmail(this.deps.directory, input.actorId);
    const declined =
      email === null
        ? null
        : await this.deps.invitations.respond(input.invitationId, email, 'declined', this.deps.clock.now());
    if (declined === null) {
      throw new InvitationNotFoundError();
    }
    this.deps.events.log({
      event: 'project.invitation.declined',
      userId: input.actorId,
      ...input.audit,
      result: 'success',
      details: { projectId: declined.projectId, invitationId: declined.id },
    });
  }
}
