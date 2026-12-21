// Tarea (plan-frontend F7, tarea 1; `Task` de openapi.yaml).
import type { Id } from '@/shared/domain';

// En el orden semántico del backend (D-24): el de las columnas del Kanban y del orden por estado.
export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'done', 'blocked'] as const;
export const TASK_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export const TASK_TYPES = ['feature', 'bug', 'chore', 'spike'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskType = (typeof TASK_TYPES)[number];

export const DEFAULT_PRIORITY: TaskPriority = 'medium';
export const DEFAULT_TYPE: TaskType = 'feature';

export interface Task {
  readonly id: Id;
  readonly projectId: Id;
  // `<KEY>-<n>`: lo asigna el backend y no cambia nunca.
  readonly code: string;
  readonly title: string;
  // `undefined` si el backend la envía vacía (D-08).
  readonly description?: string;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  readonly type: TaskType;
  // Puede ser alguien que ya no es miembro (D-19).
  readonly assigneeId?: Id;
  readonly reporterId: Id;
  // Instante ISO 8601 en UTC, medianoche del día (D-37).
  readonly dueDate?: string;
  readonly estimate?: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// Alta: sin `status`, `projectId`, `reporterId` ni `code` (REQ-Z03). Nace en `todo`.
export interface CreateTaskInput {
  readonly title: string;
  readonly type: TaskType;
  readonly description?: string;
  readonly priority?: TaskPriority;
  readonly assigneeId?: Id;
  readonly dueDate?: string;
  readonly estimate?: number;
}

// Edición: solo la lista cerrada del backend y solo lo que cambia. `null` vacía `assigneeId`,
// `dueDate` y `estimate`, y `""` vacía `description` (D-37). Nunca vacía: `{}` da 400.
export interface TaskChanges {
  readonly title?: string;
  readonly description?: string;
  readonly priority?: TaskPriority;
  readonly type?: TaskType;
  readonly assigneeId?: Id | null;
  readonly dueDate?: string | null;
  readonly estimate?: number | null;
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value);
}

export function isTaskPriority(value: unknown): value is TaskPriority {
  return typeof value === 'string' && (TASK_PRIORITIES as readonly string[]).includes(value);
}

export function isTaskType(value: unknown): value is TaskType {
  return typeof value === 'string' && (TASK_TYPES as readonly string[]).includes(value);
}
