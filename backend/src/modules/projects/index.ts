import type { Db } from 'mongodb';

import type { Clock } from '#src/shared/application/Clock.js';
import type { SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';

import { CreateProject } from '#src/modules/projects/application/CreateProject.js';
import { GetProject } from '#src/modules/projects/application/GetProject.js';
import { InviteMember } from '#src/modules/projects/application/InviteMember.js';
import { ListProjects } from '#src/modules/projects/application/ListProjects.js';
import { ChangeMemberRole, LeaveProject, RemoveMember } from '#src/modules/projects/application/Members.js';
import {
  AcceptInvitation,
  DeclineInvitation,
  ListMyInvitations,
} from '#src/modules/projects/application/MyInvitations.js';
import { ProjectAccessGuard } from '#src/modules/projects/application/ProjectAccessGuard.js';
import { CancelInvitation, ListProjectInvitations } from '#src/modules/projects/application/ProjectInvitations.js';
import { ProjectPresenter } from '#src/modules/projects/application/ProjectPresenter.js';
import { ArchiveProject, UnarchiveProject } from '#src/modules/projects/application/SetProjectArchived.js';
import { UpdateProject } from '#src/modules/projects/application/UpdateProject.js';
import type { UserDirectory } from '#src/modules/projects/domain/ports.js';
import { roleOf, type ProjectRole } from '#src/modules/projects/domain/Project.js';
import { createMembershipRoutes } from '#src/modules/projects/infrastructure/http/membershipRoutes.js';
import { createProjectRoutes } from '#src/modules/projects/infrastructure/http/projectRoutes.js';
import { MongoInvitationRepository } from '#src/modules/projects/infrastructure/persistence/MongoInvitationRepository.js';
import { MongoProjectRepository } from '#src/modules/projects/infrastructure/persistence/MongoProjectRepository.js';

export type { DirectoryUser, UserDirectory } from '#src/modules/projects/domain/ports.js';
export { MEMBERSHIP_PATHS } from '#src/modules/projects/infrastructure/http/membershipRoutes.js';
export { PROJECT_PATHS } from '#src/modules/projects/infrastructure/http/projectRoutes.js';

export interface ProjectsModuleDependencies {
  db: Db;
  clock: Clock;
  securityEvents: SecurityEventLogger;
  /** Puerto de `projects` implementado sobre el repositorio de `auth` en la composición (§3.5). */
  userDirectory: UserDirectory;
  /** Cuota de proyectos por usuario; por defecto 50 (§8.5). Los tests la inyectan más baja. */
  projectQuota?: number;
  /** Cuota de miembros por proyecto; por defecto 100 (§8.5). Los tests la inyectan más baja. */
  memberQuota?: number;
}

export interface ProjectsModule {
  routes: RouteModule;
}

/** Composición del módulo `projects` (plan-backend §3.3, regla 6): inyección manual. */
export const createProjectsModule = (deps: ProjectsModuleDependencies): ProjectsModule => {
  const { clock, securityEvents: events, userDirectory: directory } = deps;
  const projects = new MongoProjectRepository(deps.db);
  const invitations = new MongoInvitationRepository(deps.db);
  const guard = new ProjectAccessGuard(projects, events);
  const presenter = new ProjectPresenter(directory);
  const setArchived = { projects, guard, presenter, events, clock };
  const memberQuota = deps.memberQuota === undefined ? {} : { memberQuota: deps.memberQuota };
  const projectInvitations = { guard, invitations, events, clock };
  const respond = { invitations, projects, directory, presenter, events, clock, ...memberQuota };
  const members = { projects, guard, presenter, events, clock };
  const projectRoutes = createProjectRoutes({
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
  });
  const membershipRoutes = createMembershipRoutes({
    inviteMember: new InviteMember({ guard, invitations, directory, events, clock, ...memberQuota }),
    listProjectInvitations: new ListProjectInvitations(projectInvitations),
    cancelInvitation: new CancelInvitation(projectInvitations),
    listMyInvitations: new ListMyInvitations({ invitations, directory, clock }),
    acceptInvitation: new AcceptInvitation(respond),
    declineInvitation: new DeclineInvitation(respond),
    changeMemberRole: new ChangeMemberRole(members),
    removeMember: new RemoveMember(members),
    leaveProject: new LeaveProject(members),
  });
  return { routes: { name: projectRoutes.name, routes: [...projectRoutes.routes, ...membershipRoutes] } };
};

/** Pertenencia de un usuario a un proyecto, tal como la consume `tasks` (§3.5). */
export interface ProjectMembershipView {
  projectId: string;
  role: ProjectRole;
  archived: boolean;
  key: string;
}

export interface ProjectMembershipLookup {
  membershipOf(projectId: string, userId: string): Promise<ProjectMembershipView | null>;
  isMember(projectId: string, userId: string): Promise<boolean>;
}

/**
 * Implementación del puerto `ProjectMembershipChecker` de `tasks` (plan-backend §3.5) sobre el
 * repositorio de `projects`, sin que un módulo importe el interior del otro. Solo lee por la
 * barrera de §3.6 (`_id` y `members.userId` en el mismo filtro): nunca carga un proyecto sin actor.
 */
export const createProjectMembershipLookup = (db: Db): ProjectMembershipLookup => {
  const projects = new MongoProjectRepository(db);
  const membershipOf = async (projectId: string, userId: string): Promise<ProjectMembershipView | null> => {
    const project = await projects.findForMember(projectId, userId);
    const role = project === null ? null : roleOf(project, userId);
    return project === null || role === null
      ? null
      : { projectId: project.id, role, archived: project.archived, key: project.key };
  };
  return {
    membershipOf,
    isMember: async (projectId, userId) => (await membershipOf(projectId, userId)) !== null,
  };
};
