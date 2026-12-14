import type { Id, PageRequest } from '#src/shared/domain/types.js';

import type { NewProject, Project, ProjectDetailsChange } from '#src/modules/projects/domain/Project.js';

/**
 * Puertos del módulo `projects` (plan-backend F5, tarea 1). Ningún método carga un proyecto
 * por ID sin actor (§3.3, regla 7): toda lectura filtra por la pertenencia del usuario y toda
 * escritura, además, por su rol de `owner`.
 */
export interface ProjectRepository {
  /**
   * Barrera contra BOLA (§3.6): `_id` y `members.userId` en el mismo filtro. `null` si el
   * proyecto no existe o el usuario no es miembro, sin distinguir los dos casos.
   */
  findForMember(projectId: Id, userId: Id): Promise<Project | null>;
  /** Proyectos donde el usuario es miembro, incluidos los archivados; `-createdAt`, `-_id`. */
  listForMember(userId: Id, page: PageRequest): Promise<{ items: Project[]; total: number }>;
  /** Pertenencias del usuario (cuota, D-25). */
  countForMember(userId: Id): Promise<number>;
  /** Lanza `ProjectKeyTakenError` si la `key` ya existe (índice único, sin consulta previa). */
  insert(project: NewProject): Promise<Project>;
  /** Compensación del alta que supera la cuota: borra solo el proyecto creado por `createdBy`. */
  deleteCreated(projectId: Id, createdBy: Id): Promise<void>;
  /**
   * `$set` condicional de `name` y `description`: proyecto no archivado y `ownerId` con rol
   * `owner`. `null` si el filtro no casa (la causa la decide el caso de uso releyendo).
   */
  updateDetails(projectId: Id, ownerId: Id, change: ProjectDetailsChange, now: Date): Promise<Project | null>;
  /**
   * Cambia `archived` solo si tiene el valor contrario y `ownerId` es `owner`. Devuelve el
   * proyecto actualizado, o `null` si no ha cambiado nada (idempotencia, D-10).
   */
  setArchived(projectId: Id, ownerId: Id, archived: boolean, now: Date): Promise<Project | null>;
}

/** Datos públicos de un usuario para el DTO de miembros. */
export interface DirectoryUser {
  id: Id;
  name: string;
  email: string;
}

/**
 * Directorio de usuarios (§3.5): definido aquí e implementado sobre el repositorio de `auth`
 * en la composición. Resuelve un lote de IDs con una sola consulta.
 */
export interface UserDirectory {
  findByIds(ids: readonly Id[]): Promise<readonly DirectoryUser[]>;
}
