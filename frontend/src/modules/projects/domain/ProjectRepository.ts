// Puerto del módulo projects (plan-frontend F5, tarea 1; §3.1). Lo implementa `infrastructure` y lo
// inyecta un Context. Todas las operaciones fallan con AppError.
import type { Id, Paginated } from '@/shared/domain';

import type { CreateProjectInput, Project, ProjectChanges } from './Project';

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
}
