import type { Id } from '#src/shared/domain/types.js';

import type { Task } from '#src/modules/tasks/domain/Task.js';

import type { TaskAccessGuard } from '#src/modules/tasks/application/TaskAccessGuard.js';

export interface GetTaskInput {
  actorId: Id;
  taskId: Id;
}

/** Detalle de una tarea (plan-backend F7, tarea 6). Permitido en proyectos archivados. */
export class GetTask {
  constructor(private readonly guard: TaskAccessGuard) {}

  async execute(input: GetTaskInput): Promise<Task> {
    return (await this.guard.loadForMember(input.taskId, input.actorId)).task;
  }
}
