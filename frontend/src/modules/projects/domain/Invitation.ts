// Invitaciones a un proyecto (plan-frontend F6, tarea 1; `ProjectInvitation` y `MyInvitation` de
// openapi.yaml, D-18). Una invitación no da acceso: el proyecto no cambia hasta que se acepta.
import type { Id } from '@/shared/domain';

import type { ProjectRole } from './Project';

// Invitación pendiente de un proyecto, vista por un `owner`. Solo las vigentes: no hay histórico.
export interface ProjectInvitation {
  readonly id: Id;
  readonly projectId: Id;
  // Solo para pintarlo en la tabla de pendientes: nunca se guarda en un store persistente.
  readonly email: string;
  readonly role: ProjectRole;
  readonly invitedBy: Id;
  readonly expiresAt: string;
}

// Invitación dirigida al usuario actual. Sin emails (D-18): solo los nombres para decidir.
export interface MyInvitation {
  readonly id: Id;
  readonly projectId: Id;
  readonly projectName: string;
  readonly role: ProjectRole;
  readonly invitedByName: string;
  readonly expiresAt: string;
}

// Lo único que se envía al invitar (REQ-Z03).
export interface InviteMemberInput {
  readonly email: string;
  readonly role: ProjectRole;
}
