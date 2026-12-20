import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';

import {
  TaskForbiddenError,
  TaskNotFoundError,
  TaskProjectArchivedError,
  TaskProjectNotFoundError,
} from '#src/modules/tasks/domain/errors.js';
import type { ProjectMembership, ProjectMembershipChecker } from '#src/modules/tasks/domain/ports.js';
import type { Task } from '#src/modules/tasks/domain/Task.js';

import type { UnscopedTaskLookup } from '#src/modules/tasks/application/access/UnscopedTaskLookup.js';

/** Tarea cargada con la pertenencia del actor a su proyecto. */
export interface TaskAccess {
  task: Task;
  membership: ProjectMembership;
}

/**
 * Barrera contra BOLA de `tasks` (plan-backend §3.6). Es la única vía para que un caso de uso
 * cargue una tarea por ID o un proyecto por ID. Orden fijo (§3.7): pertenencia (404) → rol
 * (403) → archivado (422).
 */
export class TaskAccessGuard {
  constructor(
    private readonly lookup: UnscopedTaskLookup,
    private readonly memberships: ProjectMembershipChecker,
    private readonly events: SecurityEventLogger,
  ) {}

  /**
   * Tarea no eliminada cuyo proyecto tiene al actor como miembro. Inexistente, eliminada y «no
   * miembro» dan el mismo 404 `TASK_NOT_FOUND`.
   */
  async loadForMember(taskId: Id, userId: Id): Promise<TaskAccess> {
    const task = await this.lookup.findNotDeletedById(taskId);
    const membership = task === null ? null : await this.memberships.membershipOf(task.projectId, userId);
    if (task === null || membership === null) {
      throw new TaskNotFoundError();
    }
    return { task, membership };
  }

  /** Pertenencia del actor al proyecto de la ruta: 404 `PROJECT_NOT_FOUND` si no es miembro. */
  async loadProjectForMember(projectId: Id, userId: Id): Promise<ProjectMembership> {
    const membership = await this.memberships.membershipOf(projectId, userId);
    if (membership === null) {
      throw new TaskProjectNotFoundError();
    }
    return membership;
  }

  /** Eliminar: `owner` del proyecto o autor (`reporterId`). Si no, 403 con `abuse.forbidden`. */
  requireOwnerOrReporter(access: TaskAccess, userId: Id, audit: AuditContext): void {
    if (access.membership.role !== 'owner' && access.task.reporterId !== userId) {
      this.events.log({
        event: 'abuse.forbidden',
        userId,
        ...audit,
        result: 'failure',
        details: { projectId: access.membership.projectId, taskId: access.task.id },
      });
      throw new TaskForbiddenError();
    }
  }

  /** 422 `PROJECT_ARCHIVED` en escrituras de tareas (REQ-Z06). */
  requireWritable(membership: ProjectMembership): void {
    if (membership.archived) {
      throw new TaskProjectArchivedError();
    }
  }
}
