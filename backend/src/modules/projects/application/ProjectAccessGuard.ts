import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';

import { ForbiddenError, ProjectArchivedError, ProjectNotFoundError } from '#src/modules/projects/domain/errors.js';
import type { ProjectRepository } from '#src/modules/projects/domain/ports.js';
import { roleOf, type Project, type ProjectRole } from '#src/modules/projects/domain/Project.js';

/** Proyecto cargado con el rol del actor. */
export interface ProjectAccess {
  project: Project;
  role: ProjectRole;
}

/**
 * Barrera contra BOLA (plan-backend §3.6). Es la única vía para que un caso de uso cargue un
 * proyecto por ID. Orden fijo (§3.7): pertenencia (404) → rol (403) → archivado (422).
 */
export class ProjectAccessGuard {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly events: SecurityEventLogger,
  ) {}

  /** 404 `PROJECT_NOT_FOUND` si no existe o el actor no es miembro, sin distinguirlos. */
  async loadForMember(projectId: Id, userId: Id): Promise<ProjectAccess> {
    const project = await this.projects.findForMember(projectId, userId);
    const role = project === null ? null : roleOf(project, userId);
    if (project === null || role === null) {
      throw new ProjectNotFoundError();
    }
    return { project, role };
  }

  /** 403 `FORBIDDEN` si el actor no es `owner`, con el evento `abuse.forbidden`. */
  requireOwner(access: ProjectAccess, userId: Id, audit: AuditContext): void {
    if (access.role !== 'owner') {
      this.events.log({
        event: 'abuse.forbidden',
        userId,
        ...audit,
        result: 'failure',
        details: { projectId: access.project.id },
      });
      throw new ForbiddenError();
    }
  }

  /** 422 `PROJECT_ARCHIVED` en escrituras sobre un proyecto archivado (REQ-Z06). */
  requireWritable(access: ProjectAccess): void {
    if (access.project.archived) {
      throw new ProjectArchivedError();
    }
  }
}
