import type { Id } from '#src/shared/domain/types.js';

import type { ProjectRole } from '#src/modules/projects/domain/Project.js';

/** Estados de una invitación (plan-backend §4.2). Solo `pending` da derecho a aceptar o rechazar. */
export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export const INVITATION_STATUSES: readonly InvitationStatus[] = ['pending', 'accepted', 'declined', 'cancelled'];

/** Caducidad de una invitación: 14 días desde que se crea o se renueva. */
export const INVITATION_TTL_DAYS = 14;

/** Miembros por proyecto (§8.5, D-25): al invitar y, de forma atómica, al aceptar. */
export const MEMBER_QUOTA = 100;

/**
 * Invitación a un proyecto (plan-backend §4.2). `email` va normalizado y se usa solo como valor
 * de igualdad. Una invitación no da acceso: el proyecto no cambia hasta que se acepta.
 */
export interface ProjectInvitation {
  id: Id;
  projectId: Id;
  email: string;
  role: ProjectRole;
  invitedBy: Id;
  status: InvitationStatus;
  expiresAt: Date;
}

/** Invitación vigente del actor con el nombre del proyecto (DTO `MyInvitation`). */
export interface InviteeInvitation extends ProjectInvitation {
  projectName: string;
}

export interface PendingInvitationRequest {
  projectId: Id;
  email: string;
  role: ProjectRole;
  invitedBy: Id;
  expiresAt: Date;
}

export const invitationExpiry = (now: Date): Date => new Date(now.getTime() + INVITATION_TTL_DAYS * 86_400_000);

/** Vigente: `pending` y sin caducar (el TTL de MongoDB borra con retraso, §4.1). */
export const isOpen = (invitation: ProjectInvitation, now: Date): boolean =>
  invitation.status === 'pending' && invitation.expiresAt.getTime() > now.getTime();
