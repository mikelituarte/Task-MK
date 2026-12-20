import type { Clock } from '#src/shared/application/Clock.js';
import type { IdGenerator } from '#src/shared/application/IdGenerator.js';
import type { Id } from '#src/shared/domain/types.js';

import { AssigneeNotMemberError, TaskQuotaExceededError } from '#src/modules/tasks/domain/errors.js';
import type { ProjectMembershipChecker, TaskCodeSequence, TaskRepository } from '#src/modules/tasks/domain/ports.js';
import { Task, TASK_QUOTA, taskCode, type TaskPriority, type TaskType } from '#src/modules/tasks/domain/Task.js';

import type { TaskAccessGuard } from '#src/modules/tasks/application/TaskAccessGuard.js';

export interface CreateTaskInput {
  actorId: Id;
  projectId: Id;
  title: string;
  type: TaskType;
  description?: string;
  priority?: TaskPriority;
  /** `null` equivale a no indicarlo (decisión de BE-F7). */
  assigneeId?: Id | null;
  dueDate?: Date | null;
  estimate?: number | null;
}

export interface CreateTaskDependencies {
  guard: TaskAccessGuard;
  tasks: TaskRepository;
  sequence: TaskCodeSequence;
  memberships: ProjectMembershipChecker;
  ids: IdGenerator;
  clock: Clock;
  /** Cuota de tareas por proyecto; por defecto 10 000. Los tests la inyectan más baja. */
  quota?: number;
}

/**
 * Alta de tarea (plan-backend F7, tarea 4), en este orden: pertenencia (404) → archivado (422)
 * → cuota (422) → `assigneeId` (422) → contador → inserción.
 *
 * Cuota (D-25, decisión de BE-F7): cuenta también las eliminadas aún no purgadas, y se comprueba
 * antes de insertar, sin compensación. Con altas simultáneas puede excederse levemente; §4.5 lo
 * acepta, frenado por el límite de mutaciones.
 */
export class CreateTask {
  private readonly quota: number;

  constructor(private readonly deps: CreateTaskDependencies) {
    this.quota = deps.quota ?? TASK_QUOTA;
  }

  async execute(input: CreateTaskInput): Promise<Task> {
    const { guard, tasks } = this.deps;
    const membership = await guard.loadProjectForMember(input.projectId, input.actorId);
    guard.requireWritable(membership);
    if ((await tasks.countForQuota(membership.projectId)) >= this.quota) {
      throw new TaskQuotaExceededError();
    }
    const assigneeId = input.assigneeId ?? null;
    if (assigneeId !== null && !(await this.deps.memberships.isMember(membership.projectId, assigneeId))) {
      throw new AssigneeNotMemberError();
    }
    const n = await this.deps.sequence.next(membership.projectId);
    const task = Task.create({
      id: this.deps.ids.generate(),
      projectId: membership.projectId,
      code: taskCode(membership.key, n),
      title: input.title,
      type: input.type,
      reporterId: input.actorId,
      ...(input.description === undefined ? {} : { description: input.description }),
      ...(input.priority === undefined ? {} : { priority: input.priority }),
      assigneeId,
      dueDate: input.dueDate ?? null,
      estimate: input.estimate ?? null,
      now: this.deps.clock.now(),
    });
    await tasks.insert(task);
    return task;
  }
}
