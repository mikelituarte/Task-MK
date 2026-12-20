import type { Id } from '#src/shared/domain/types.js';

/** Estados de una tarea, en el orden semántico de D-24 (`sort=status`). */
export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'done', 'blocked'] as const;
/** Prioridades, de menor a mayor (D-24: `sort=priority` ordena `low < medium < high < critical`). */
export const TASK_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export const TASK_TYPES = ['feature', 'bug', 'chore', 'spike'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskType = (typeof TASK_TYPES)[number];

/** Longitudes tras recortar los espacios de los extremos (decisión de BE-F7). */
export const TASK_TITLE_MIN_LENGTH = 3;
export const TASK_TITLE_MAX_LENGTH = 200;
export const TASK_DESCRIPTION_MAX_LENGTH = 10_000;
/** `estimate`: entero de 0 a 1 000 000. El plan no fija la unidad; el máximo es solo una cota. */
export const TASK_ESTIMATE_MAX = 1_000_000;
/** `dueDate`: desde 2000-01-01 (incluido) hasta 2100-01-01 (excluido), en UTC. Se admiten fechas pasadas. */
export const TASK_DUE_DATE_MIN = new Date('2000-01-01T00:00:00.000Z');
export const TASK_DUE_DATE_MAX = new Date('2100-01-01T00:00:00.000Z');

/** Tareas por proyecto, incluidas las eliminadas aún no purgadas (§8.5, D-25). */
export const TASK_QUOTA = 10_000;

/** Estado completo de una tarea (plan-backend §4.2 y §4.3). Los vacíos son `null` o `""` (D-17). */
export interface TaskSnapshot {
  id: Id;
  projectId: Id;
  /** `<KEY>-<n>`, secuencial por proyecto; nunca se reutiliza. */
  code: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  type: TaskType;
  assigneeId: Id | null;
  reporterId: Id;
  dueDate: Date | null;
  estimate: number | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Campos de `UpdateTask`: la lista cerrada de §8.1 (REQ-Z03). `status` no está. */
export interface TaskChange {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  type?: TaskType;
  assigneeId?: Id | null;
  dueDate?: Date | null;
  estimate?: number | null;
}

export type TaskEditableField = keyof TaskChange;

export const TASK_EDITABLE_FIELDS: readonly TaskEditableField[] = [
  'title',
  'description',
  'priority',
  'type',
  'assigneeId',
  'dueDate',
  'estimate',
];

export interface NewTask {
  id: Id;
  projectId: Id;
  code: string;
  title: string;
  type: TaskType;
  reporterId: Id;
  description?: string;
  priority?: TaskPriority;
  assigneeId?: Id | null;
  dueDate?: Date | null;
  estimate?: number | null;
  now: Date;
}

/** `code` de la tarea número `n` de un proyecto con clave `key`. */
export const taskCode = (key: string, n: number): string => `${key}-${n}`;

/**
 * Tarea (plan-backend §4.3). `status` solo cambia con `changeStatus`, con transiciones libres
 * (D-27); `edit` no lo toca. El resto de campos solo cambia con `edit`, por la lista cerrada.
 */
export class Task {
  private constructor(private state: TaskSnapshot) {}

  /** Alta: siempre `todo` y prioridad `medium` por defecto; vacíos según D-17. */
  static create(input: NewTask): Task {
    return new Task({
      id: input.id,
      projectId: input.projectId,
      code: input.code,
      title: input.title,
      description: input.description ?? '',
      status: 'todo',
      priority: input.priority ?? 'medium',
      type: input.type,
      assigneeId: input.assigneeId ?? null,
      reporterId: input.reporterId,
      dueDate: input.dueDate ?? null,
      estimate: input.estimate ?? null,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  /** Reconstrucción desde persistencia. */
  static restore(snapshot: TaskSnapshot): Task {
    return new Task({ ...snapshot });
  }

  get id(): Id {
    return this.state.id;
  }

  get projectId(): Id {
    return this.state.projectId;
  }

  get status(): TaskStatus {
    return this.state.status;
  }

  get assigneeId(): Id | null {
    return this.state.assigneeId;
  }

  get reporterId(): Id {
    return this.state.reporterId;
  }

  /** Copia del estado: el llamante no puede modificar la entidad a través de ella. */
  snapshot(): TaskSnapshot {
    return { ...this.state };
  }

  /** Cambia el estado. Devuelve `false` (sin tocar `updatedAt`) si ya tenía ese estado. */
  changeStatus(status: TaskStatus, now: Date): boolean {
    if (this.state.status === status) {
      return false;
    }
    this.state = { ...this.state, status, updatedAt: now };
    return true;
  }

  /**
   * Aplica una edición. Repetir los valores actuales también actualiza `updatedAt` (decisión de
   * BE-F7, como `PATCH /projects`). Devuelve los campos que la escritura debe fijar.
   */
  edit(change: TaskChange, now: Date): TaskEditableField[] {
    const fields = TASK_EDITABLE_FIELDS.filter((field) => change[field] !== undefined);
    const next: TaskSnapshot = { ...this.state, updatedAt: now };
    for (const field of fields) {
      Object.assign(next, { [field]: change[field] });
    }
    this.state = next;
    return fields;
  }
}
