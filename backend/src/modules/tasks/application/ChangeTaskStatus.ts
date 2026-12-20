import type { Clock } from '#src/shared/application/Clock.js';
import type { Id } from '#src/shared/domain/types.js';

import { TaskNotFoundError } from '#src/modules/tasks/domain/errors.js';
import type { TaskRepository } from '#src/modules/tasks/domain/ports.js';
import type { Task, TaskStatus } from '#src/modules/tasks/domain/Task.js';

import type { TaskAccessGuard } from '#src/modules/tasks/application/TaskAccessGuard.js';

export interface ChangeTaskStatusInput {
  actorId: Id;
  taskId: Id;
  status: TaskStatus;
}

export interface ChangeTaskStatusDependencies {
  guard: TaskAccessGuard;
  tasks: TaskRepository;
  clock: Clock;
}

/**
 * Cambio de estado (plan-backend F7, tarea 6) por `task.changeStatus`, con transiciones libres
 * (D-27): pertenencia (404) → archivado (422). El mismo estado responde 200 sin escribir ni tocar
 * `updatedAt` (decisión de BE-F7). Solo escribe `status` y `updatedAt`.
 */
export class ChangeTaskStatus {
  constructor(private readonly deps: ChangeTaskStatusDependencies) {}

  async execute(input: ChangeTaskStatusInput): Promise<Task> {
    const { guard } = this.deps;
    const { task, membership } = await guard.loadForMember(input.taskId, input.actorId);
    guard.requireWritable(membership);
    if (!task.changeStatus(input.status, this.deps.clock.now())) {
      return task;
    }
    const saved = await this.deps.tasks.saveStatus(task);
    if (saved === null) {
      throw new TaskNotFoundError();
    }
    return saved;
  }
}
