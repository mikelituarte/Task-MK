import type { Id } from '#src/shared/domain/types.js';

import type { DirectoryUser, UserDirectory } from '#src/modules/projects/domain/ports.js';
import { roleOf, type Project, type ProjectRole } from '#src/modules/projects/domain/Project.js';

/** Miembro resuelto. `email` solo existe si el actor es `owner` del proyecto (SEC-017). */
export interface ProjectMemberView {
  userId: Id;
  name: string;
  role: ProjectRole;
  email?: string;
}

export interface ProjectView {
  project: Project;
  members: ProjectMemberView[];
}

/** Nombre de un miembro que el directorio no encuentra (caso anómalo). Nunca lleva `email`. */
export const UNKNOWN_MEMBER_NAME = 'Usuario eliminado';

/**
 * Resuelve los miembros de uno o varios proyectos con **una** consulta al directorio por
 * petición (plan-backend F5, tarea 6), y aplica la regla del `email` según el rol del actor
 * en cada proyecto.
 */
export class ProjectPresenter {
  constructor(private readonly directory: UserDirectory) {}

  async present(projects: readonly Project[], actorId: Id): Promise<ProjectView[]> {
    const ids = [...new Set(projects.flatMap((project) => project.members.map((member) => member.userId)))];
    const users = new Map<Id, DirectoryUser>();
    if (ids.length > 0) {
      for (const user of await this.directory.findByIds(ids)) {
        users.set(user.id, user);
      }
    }
    return projects.map((project) => {
      const actorIsOwner = roleOf(project, actorId) === 'owner';
      return {
        project,
        members: project.members.map((member): ProjectMemberView => {
          const user = users.get(member.userId);
          const view: ProjectMemberView = {
            userId: member.userId,
            name: user?.name ?? UNKNOWN_MEMBER_NAME,
            role: member.role,
          };
          if (actorIsOwner && user !== undefined) {
            view.email = user.email;
          }
          return view;
        }),
      };
    });
  }

  async presentOne(project: Project, actorId: Id): Promise<ProjectView> {
    const [view] = await this.present([project], actorId);
    if (view === undefined) {
      throw new Error('ProjectPresenter: sin vista para el proyecto');
    }
    return view;
  }
}
