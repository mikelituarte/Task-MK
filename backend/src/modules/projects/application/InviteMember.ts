import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import { normalizeEmail } from '#src/shared/domain/email.js';
import type { Id } from '#src/shared/domain/types.js';

import { MemberQuotaExceededError } from '#src/modules/projects/domain/errors.js';
import type { InvitationRepository, UserDirectory } from '#src/modules/projects/domain/ports.js';
import { invitationExpiry, MEMBER_QUOTA } from '#src/modules/projects/domain/ProjectInvitation.js';
import { roleOf, type ProjectRole } from '#src/modules/projects/domain/Project.js';

import type { ProjectAccessGuard } from '#src/modules/projects/application/ProjectAccessGuard.js';

export interface InviteMemberInput {
  actorId: Id;
  projectId: Id;
  email: string;
  role: ProjectRole;
  audit: AuditContext;
}

export interface InviteMemberDependencies {
  guard: ProjectAccessGuard;
  invitations: InvitationRepository;
  directory: UserDirectory;
  events: SecurityEventLogger;
  clock: Clock;
  /** Miembros por proyecto; por defecto 100. Los tests la inyectan más baja. */
  memberQuota?: number;
}

/**
 * Invitar (plan-backend F6, tarea 2). Orden: pertenencia (404) → `owner` (403) → archivado
 * (422) → cuota de miembros (422, D-25: solo cuenta `members`).
 *
 * Respuesta neutra (SEC-014, D-42): el llamante responde siempre lo mismo. Los tres casos (email
 * con cuenta, sin cuenta y ya miembro) hacen el mismo trabajo hasta aquí: una lectura de
 * `projects` y una de `users`. Con cuenta o sin ella, además, el mismo `upsert`. Ya miembro no
 * crea nada ni emite evento: esa diferencia solo revela la pertenencia, que el `owner` ya ve.
 */
export class InviteMember {
  private readonly quota: number;

  constructor(private readonly deps: InviteMemberDependencies) {
    this.quota = deps.memberQuota ?? MEMBER_QUOTA;
  }

  async execute(input: InviteMemberInput): Promise<void> {
    const { guard } = this.deps;
    const access = await guard.loadForMember(input.projectId, input.actorId);
    guard.requireOwner(access, input.actorId, input.audit);
    guard.requireWritable(access);
    if (access.project.members.length >= this.quota) {
      throw new MemberQuotaExceededError();
    }
    const email = normalizeEmail(input.email);
    const existingUserId = await this.deps.directory.findIdByEmail(email);
    if (existingUserId !== null && roleOf(access.project, existingUserId) !== null) {
      return;
    }
    const now = this.deps.clock.now();
    const { invitation, created } = await this.deps.invitations.upsertPending({
      projectId: access.project.id,
      email,
      role: input.role,
      invitedBy: input.actorId,
      expiresAt: invitationExpiry(now),
    });
    // Nunca el email invitado (§8.9): solo IDs.
    this.deps.events.log({
      event: 'project.invitation.created',
      userId: input.actorId,
      ...input.audit,
      result: 'success',
      details: { projectId: access.project.id, invitationId: invitation.id, role: invitation.role, renewed: !created },
    });
  }
}
