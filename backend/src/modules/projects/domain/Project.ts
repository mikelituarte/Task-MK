import type { Id } from '#src/shared/domain/types.js';

/** Rol de un miembro. Los permisos salen solo de `members[].role`, nunca de `createdBy` (SEC-018). */
export type ProjectRole = 'owner' | 'member';

export const PROJECT_ROLES: readonly ProjectRole[] = ['owner', 'member'];

export interface ProjectMember {
  userId: Id;
  role: ProjectRole;
}

/** Proyecto (plan-backend §4.2). `key` y `createdBy` son inmutables. */
export interface Project {
  id: Id;
  key: string;
  name: string;
  /** Siempre string; vacío si no se indicó (D-17). */
  description: string;
  createdBy: Id;
  members: ProjectMember[];
  archived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** `key`: de 2 a 6 letras mayúsculas, única global. Las minúsculas no se convierten. */
export const PROJECT_KEY_PATTERN = /^[A-Z]{2,6}$/;
/** Longitudes tras recortar los espacios de alrededor. */
export const PROJECT_NAME_MIN_LENGTH = 3;
export const PROJECT_NAME_MAX_LENGTH = 100;
export const PROJECT_DESCRIPTION_MAX_LENGTH = 2000;

/** Pertenencias por usuario, comprobadas solo al crear (§8.5, D-25). */
export const PROJECT_QUOTA = 50;

export interface NewProject {
  key: string;
  name: string;
  description: string;
  /** El creador queda como único `owner`. */
  createdBy: Id;
  now: Date;
}

/** Cambios de `UpdateProject`: solo `name` y `description` (REQ-Z03). */
export interface ProjectDetailsChange {
  name?: string;
  description?: string;
}

/** Rol del usuario en el proyecto, o `null` si no es miembro. */
export const roleOf = (project: Project, userId: Id): ProjectRole | null =>
  project.members.find((member) => member.userId === userId)?.role ?? null;
