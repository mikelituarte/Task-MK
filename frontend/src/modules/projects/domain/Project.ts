// Proyecto y sus miembros (plan-frontend F5, tarea 1; `Project` de openapi.yaml).
import type { Id } from '@/shared/domain';

export type ProjectRole = 'owner' | 'member';

export const PROJECT_ROLES: readonly ProjectRole[] = ['owner', 'member'];

export interface ProjectMember {
  readonly userId: Id;
  readonly name: string;
  readonly role: ProjectRole;
  // Solo si quien pide es `owner` del proyecto (SEC-017). Nunca se deduce.
  readonly email?: string;
}

export interface Project {
  readonly id: Id;
  readonly key: string;
  readonly name: string;
  // `undefined` si el backend la envía vacía (D-08).
  readonly description?: string;
  // Sin permisos: los permisos salen solo de `members[].role` (SEC-018).
  readonly createdBy: Id;
  // En el orden en que se unieron.
  readonly members: readonly ProjectMember[];
  readonly archived: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateProjectInput {
  readonly key: string;
  readonly name: string;
  readonly description?: string;
}

// Solo `name` y `description`, y solo los que cambian (REQ-Z03). Nunca vacío: el backend da 400.
export type ProjectChanges =
  { readonly name: string; readonly description?: string } | { readonly name?: string; readonly description: string };
