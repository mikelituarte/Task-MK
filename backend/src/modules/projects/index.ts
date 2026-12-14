import type { Db } from 'mongodb';

import type { Clock } from '#src/shared/application/Clock.js';
import type { SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';

import { CreateProject } from '#src/modules/projects/application/CreateProject.js';
import { GetProject } from '#src/modules/projects/application/GetProject.js';
import { ListProjects } from '#src/modules/projects/application/ListProjects.js';
import { ProjectAccessGuard } from '#src/modules/projects/application/ProjectAccessGuard.js';
import { ProjectPresenter } from '#src/modules/projects/application/ProjectPresenter.js';
import { ArchiveProject, UnarchiveProject } from '#src/modules/projects/application/SetProjectArchived.js';
import { UpdateProject } from '#src/modules/projects/application/UpdateProject.js';
import type { UserDirectory } from '#src/modules/projects/domain/ports.js';
import { createProjectRoutes } from '#src/modules/projects/infrastructure/http/projectRoutes.js';
import { MongoProjectRepository } from '#src/modules/projects/infrastructure/persistence/MongoProjectRepository.js';

export type { DirectoryUser, UserDirectory } from '#src/modules/projects/domain/ports.js';
export { PROJECT_PATHS } from '#src/modules/projects/infrastructure/http/projectRoutes.js';

export interface ProjectsModuleDependencies {
  db: Db;
  clock: Clock;
  securityEvents: SecurityEventLogger;
  /** Puerto de `projects` implementado sobre el repositorio de `auth` en la composición (§3.5). */
  userDirectory: UserDirectory;
  /** Cuota de proyectos por usuario; por defecto 50 (§8.5). Los tests la inyectan más baja. */
  projectQuota?: number;
}

export interface ProjectsModule {
  routes: RouteModule;
}

/** Composición del módulo `projects` (plan-backend §3.3, regla 6): inyección manual. */
export const createProjectsModule = (deps: ProjectsModuleDependencies): ProjectsModule => {
  const { clock, securityEvents: events } = deps;
  const projects = new MongoProjectRepository(deps.db);
  const guard = new ProjectAccessGuard(projects, events);
  const presenter = new ProjectPresenter(deps.userDirectory);
  const setArchived = { projects, guard, presenter, events, clock };
  return {
    routes: createProjectRoutes({
      createProject: new CreateProject({
        projects,
        presenter,
        clock,
        ...(deps.projectQuota === undefined ? {} : { quota: deps.projectQuota }),
      }),
      listProjects: new ListProjects(projects, presenter),
      getProject: new GetProject(guard, presenter),
      updateProject: new UpdateProject({ projects, guard, presenter, clock }),
      archiveProject: new ArchiveProject(setArchived),
      unarchiveProject: new UnarchiveProject(setArchived),
    }),
  };
};
