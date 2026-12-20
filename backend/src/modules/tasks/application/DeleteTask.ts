import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';

import { TaskNotFoundError } from '#src/modules/tasks/domain/errors.js';
import type { TaskRepository } from '#src/modules/tasks/domain/ports.js';

import type { TaskAccessGuard } from '#src/modules/tasks/application/TaskAccessGuard.js';

export interface DeleteTaskInput {
  actorId: Id;
  taskId: Id;
  audit: AuditContext;
}

export interface DeleteTaskDependencies {
  guard: TaskAccessGuard;
  tasks: TaskRepository;
  events: SecurityEventLogger;
  clock: Clock;
}

/**
 * Borrado lógico (plan-backend F7, tarea 7): pertenencia (404) → `owner` o autor (403) →
 * archivado (422) → `deletedAt` y `deletedBy` con un único `updateOne` condicional. El evento
 * `task.deleted` lleva `projectId` y `taskId`; nunca `title`, `description` ni `code` (§8.9).
 */
export class DeleteTask {
  constructor(private readonly deps: DeleteTaskDependencies) {}

  async execute(input: DeleteTaskInput): Promise<void> {
    const { guard } = this.deps;
    const access = await guard.loadForMember(input.taskId, input.actorId);
    guard.requireOwnerOrReporter(access, input.actorId, input.audit);
    guard.requireWritable(access.membership);
    if (!(await this.deps.tasks.markDeleted(access.task, input.actorId, this.deps.clock.now()))) {
      // Otra petición la eliminó entretanto.
      throw new TaskNotFoundError();
    }
    this.deps.events.log({
      event: 'task.deleted',
      userId: input.actorId,
      ...input.audit,
      result: 'success',
      details: { projectId: access.membership.projectId, taskId: access.task.id },
    });
  }
}
