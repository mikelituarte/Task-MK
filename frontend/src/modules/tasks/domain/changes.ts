// Diferencias entre el formulario y la tarea guardada (plan-frontend F7, tarea 6; REQ-Z03). El
// `PATCH` lleva solo los campos que cambian; sin cambios no hay petición (`{}` da 400). Un
// `assigneeId` que no cambia no se envía, aunque ya no sea miembro (D-34).
import type { Id } from '@/shared/domain';

import type { Task, TaskChanges, TaskPriority, TaskType } from './Task';

// Valores ya normalizados: textos recortados y vacíos como `""` o `null`.
export interface TaskFormValues {
  readonly title: string;
  readonly description: string;
  readonly priority: TaskPriority;
  readonly type: TaskType;
  readonly assigneeId: Id | null;
  readonly dueDate: string | null;
  readonly estimate: number | null;
}

export function taskChanges(values: TaskFormValues, task: Task): TaskChanges | null {
  const changes: { -readonly [K in keyof TaskChanges]: TaskChanges[K] } = {};
  if (values.title !== task.title) {
    changes.title = values.title;
  }
  if (values.description !== (task.description ?? '')) {
    changes.description = values.description;
  }
  if (values.priority !== task.priority) {
    changes.priority = values.priority;
  }
  if (values.type !== task.type) {
    changes.type = values.type;
  }
  if (values.assigneeId !== (task.assigneeId ?? null)) {
    changes.assigneeId = values.assigneeId;
  }
  if (!sameInstant(values.dueDate, task.dueDate ?? null)) {
    changes.dueDate = values.dueDate;
  }
  if (values.estimate !== (task.estimate ?? null)) {
    changes.estimate = values.estimate;
  }
  return Object.keys(changes).length === 0 ? null : changes;
}

// `2027-03-01T00:00:00Z` y `2027-03-01T00:00:00.000Z` son el mismo instante.
function sameInstant(a: string | null, b: string | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return new Date(a).getTime() === new Date(b).getTime();
}
