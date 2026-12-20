// Puerto del módulo projects (plan-frontend F5 y F6, tarea 1; §3.1). Lo implementa `infrastructure`
// y lo inyecta un Context. Todas las operaciones fallan con AppError.
import type { Id, Paginated } from '@/shared/domain';

import type { InviteMemberInput, MyInvitation, ProjectInvitation } from './Invitation';
import type { CreateProjectInput, Project, ProjectChanges, ProjectRole } from './Project';

export interface PageRequest {
  readonly page: number;
  readonly pageSize: number;
}

export interface ProjectRepository {
  // Mis proyectos, incluidos los archivados, del más reciente al más antiguo.
  list(page: PageRequest): Promise<Paginated<Project>>;
  // 404 si no existe o no soy miembro, sin distinguirlos (SEC-015).
  get(projectId: Id): Promise<Project>;
  create(input: CreateProjectInput): Promise<Project>;
  update(projectId: Id, changes: ProjectChanges): Promise<Project>;
  // Idempotentes: devuelven el proyecto.
  archive(projectId: Id): Promise<Project>;
  unarchive(projectId: Id): Promise<Project>;

  // Invitaciones del proyecto (solo `owner`). Invitar no devuelve nada: la respuesta es siempre la
  // misma, exista o no la cuenta y aunque ya sea miembro (SEC-014).
  invite(projectId: Id, input: InviteMemberInput): Promise<void>;
  listInvitations(projectId: Id, page: PageRequest): Promise<Paginated<ProjectInvitation>>;
  cancelInvitation(projectId: Id, invitationId: Id): Promise<void>;

  // Mis invitaciones pendientes, también las de proyectos archivados.
  listMyInvitations(page: PageRequest): Promise<Paginated<MyInvitation>>;
  // Devuelve el proyecto, ya como miembro.
  acceptInvitation(invitationId: Id): Promise<Project>;
  declineInvitation(invitationId: Id): Promise<void>;

  // Miembros. Cambiar el rol devuelve el proyecto; quitar y abandonar, nada.
  changeMemberRole(projectId: Id, userId: Id, role: ProjectRole): Promise<Project>;
  removeMember(projectId: Id, userId: Id): Promise<void>;
  leave(projectId: Id): Promise<void>;
}
