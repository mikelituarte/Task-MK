import type { Id, PageRequest } from '#src/shared/domain/types.js';

import type {
  InvitationStatus,
  InviteeInvitation,
  PendingInvitationRequest,
  ProjectInvitation,
} from '#src/modules/projects/domain/ProjectInvitation.js';
import type { NewProject, Project, ProjectDetailsChange, ProjectRole } from '#src/modules/projects/domain/Project.js';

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
  /**
   * Paso 1 de «Aceptar invitación» (§4.5): un único `updateOne` condicional con `$push` del
   * invitado, si el proyecto no está archivado, el usuario aún no es miembro y hay menos de
   * `quota` miembros, todo en el mismo filtro. Si no casa, relee solo lo necesario para dar la
   * causa. El llamante ya ha comprobado que la invitación vigente es del usuario: el proyecto
   * solo se devuelve si el usuario es (o acaba de ser) miembro.
   */
  joinFromInvitation(projectId: Id, userId: Id, role: ProjectRole, quota: number, now: Date): Promise<JoinResult>;
  /**
   * Cambia el rol de `targetId` con un único `updateOne` condicional (§4.5, «Último `owner`»):
   * `ownerId` sigue siendo `owner`, el proyecto no está archivado, el objetivo tiene otro rol y,
   * si se degrada a un `owner`, queda al menos otro (`$expr`). `null` si el filtro no casa.
   */
  changeMemberRole(projectId: Id, ownerId: Id, targetId: Id, role: ProjectRole, now: Date): Promise<Project | null>;
  /**
   * Retira a `targetId` con un único `updateOne` condicional: `actorId` es `owner` (o es el propio
   * objetivo, al abandonar) y, si el objetivo es `owner`, queda al menos otro. `false` si no casa.
   */
  removeMember(projectId: Id, actorId: Id, targetId: Id, now: Date): Promise<boolean>;
}

/** Resultado del paso 1 de aceptar una invitación. */
export type JoinResult =
  { outcome: 'joined' | 'already-member'; project: Project } | { outcome: 'archived' | 'quota' | 'not-found' };

/**
 * Invitaciones (plan-backend F6). Toda consulta de invitaciones vigentes filtra `status:
 * 'pending'` y `expiresAt > now`. Ninguna devuelve una invitación por ID sin acotarla al
 * proyecto ya cargado por el guard o al email del actor.
 */
export interface InvitationRepository {
  /**
   * Un único `findOneAndUpdate` con `upsert` sobre la invitación `pending` de (`projectId`,
   * `email`), que renueva `role`, `invitedBy` y `expiresAt` y mantiene su `id`. Una colisión
   * concurrente del índice único parcial se reintenta una vez.
   */
  upsertPending(request: PendingInvitationRequest): Promise<{ invitation: ProjectInvitation; created: boolean }>;
  /** Vigentes del proyecto, `-expiresAt`, `-_id`. */
  listOpenForProject(
    projectId: Id,
    now: Date,
    page: PageRequest,
  ): Promise<{ items: ProjectInvitation[]; total: number }>;
  /** Marca `cancelled` la invitación vigente con ese `_id` **dentro** de `projectId`. */
  cancelOpen(invitationId: Id, projectId: Id, now: Date): Promise<ProjectInvitation | null>;
  /**
   * Vigentes del email del actor, `-expiresAt`, `-_id`, con el nombre del proyecto. Los nombres
   * se leen con una consulta acotada a los `projectId` de esas mismas invitaciones: el método
   * no acepta IDs de proyecto del llamante (§3.3, regla 7).
   */
  listOpenForInvitee(
    email: string,
    now: Date,
    page: PageRequest,
  ): Promise<{ items: InviteeInvitation[]; total: number }>;
  /** La invitación vigente con ese `_id` y ese email, o `null`. */
  findOpenForInvitee(invitationId: Id, email: string, now: Date): Promise<ProjectInvitation | null>;
  /** Marca `accepted` o `declined` la invitación vigente con ese `_id` y ese email. */
  respond(
    invitationId: Id,
    email: string,
    status: Extract<InvitationStatus, 'accepted' | 'declined'>,
    now: Date,
  ): Promise<ProjectInvitation | null>;
}

/** Datos públicos de un usuario para el DTO de miembros. */
export interface DirectoryUser {
  id: Id;
  name: string;
  email: string;
}

/**
 * Directorio de usuarios (§3.5): definido aquí e implementado sobre el repositorio de `auth`
 * en la composición. Nunca expone `passwordHash` ni campos de estado.
 */
export interface UserDirectory {
  /** Lote de IDs con una sola consulta (miembros, `invitedByName`, email del actor). */
  findByIds(ids: readonly Id[]): Promise<readonly DirectoryUser[]>;
  /** ID de la cuenta con ese email normalizado, o `null`: solo para detectar «ya miembro». */
  findIdByEmail(email: string): Promise<Id | null>;
}
