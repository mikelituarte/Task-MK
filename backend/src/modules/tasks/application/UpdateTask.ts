import type { Clock } from '#src/shared/application/Clock.js';
import type { Id } from '#src/shared/domain/types.js';

import { AssigneeNotMemberError, TaskNotFoundError } from '#src/modules/tasks/domain/errors.js';
import type { ProjectMembershipChecker, TaskRepository } from '#src/modules/tasks/domain/ports.js';
import type { Task, TaskChange } from '#src/modules/tasks/domain/Task.js';

import type { TaskAccessGuard } from '#src/modules/tasks/application/TaskAccessGuard.js';

export interface UpdateTaskInput {
  actorId: Id;
  taskId: Id;
  /** Solo la lista cerrada de §8.1; cualquier otra clave ya dio 400 en la validación (REQ-Z03). */
  change: TaskChange;
}

export interface UpdateTaskDependencies {
  guard: TaskAccessGuard;
  tasks: TaskRepository;
  memberships: ProjectMembershipChecker;
  clock: Clock;
}

/**
 * Edición de una tarea (plan-backend F7, tarea 6): pertenencia (404) → archivado (422) →
 * `assigneeId`, solo si cambia (D-34) → escritura condicional. Si la tarea se elimina entre la
 * lectura y la escritura, el filtro no casa y se responde 404: nunca se resucita.
 */
export class UpdateTask {
  constructor(private readonly deps: UpdateTaskDependencies) {}

  async execute(input: UpdateTaskInput): Promise<Task> {
    const { guard } = this.deps;
    const { task, membership } = await guard.loadForMember(input.taskId, input.actorId);
    guard.requireWritable(membership);
    const assigneeId = input.change.assigneeId;
    if (
      assigneeId !== undefined &&
      assigneeId !== null &&
      assigneeId !== task.assigneeId &&
      !(await this.deps.memberships.isMember(membership.projectId, assigneeId))
    ) {
      throw new AssigneeNotMemberError();
    }
    const fields = task.edit(input.change, this.deps.clock.now());
    const saved = await this.deps.tasks.saveChanges(task, fields);
    if (saved === null) {
      throw new TaskNotFoundError();
    }
    return saved;
  }
}
