import type { Id, Paginated } from '#src/shared/domain/types.js';

import type { TaskListQuery, TaskRepository } from '#src/modules/tasks/domain/ports.js';
import type { Task } from '#src/modules/tasks/domain/Task.js';

import type { TaskAccessGuard } from '#src/modules/tasks/application/TaskAccessGuard.js';

export interface ListTasksInput {
  actorId: Id;
  projectId: Id;
  query: TaskListQuery;
}

/**
 * Tareas no eliminadas del proyecto (plan-backend F7, tarea 5): pertenencia primero (404).
 * Permitido en proyectos archivados. `projectId` va siempre en el filtro.
 */
export class ListTasks {
  constructor(
    private readonly guard: TaskAccessGuard,
    private readonly tasks: TaskRepository,
  ) {}

  async execute(input: ListTasksInput): Promise<Paginated<Task>> {
    const membership = await this.guard.loadProjectForMember(input.projectId, input.actorId);
    const { items, total } = await this.tasks.list(membership.projectId, input.query);
    return { data: items, meta: { page: input.query.page.page, pageSize: input.query.page.pageSize, total } };
  }
}
