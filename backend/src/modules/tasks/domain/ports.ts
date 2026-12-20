import type { Id, PageRequest } from '#src/shared/domain/types.js';

import type { Task, TaskEditableField, TaskPriority, TaskStatus, TaskType } from '#src/modules/tasks/domain/Task.js';

/** Campos de `sort` (§8.2). Con `-` delante, descendente. */
export const TASK_SORT_FIELDS = ['createdAt', 'updatedAt', 'dueDate', 'priority', 'status'] as const;
export type TaskSortField = (typeof TASK_SORT_FIELDS)[number];

export interface TaskSort {
  field: TaskSortField;
  direction: 'asc' | 'desc';
}

/** Orden por defecto: `-createdAt`, con `-_id` de desempate. */
export const DEFAULT_TASK_SORT: TaskSort = { field: 'createdAt', direction: 'desc' };

/** Filtros de `ListTasks`: un único valor por campo, ya validado. `q` es texto literal. */
export interface TaskFilters {
  status?: TaskStatus;
  priority?: TaskPriority;
  type?: TaskType;
  assigneeId?: Id;
  q?: string;
}

export interface TaskListQuery {
  filters: TaskFilters;
  sort: TaskSort;
  page: PageRequest;
}

/**
 * Repositorio de tareas (plan-backend F7). **Ningún método devuelve ni modifica una tarea
 * eliminada** (REQ-Z07): el adaptador Mongo añade `deletedAt: null` a toda consulta y escritura
 * desde una única función. No hay lectura por ID sin actor: la única está en el puerto interno
 * del guard (`application/access/UnscopedTaskLookup.ts`, §3.6). Todo método recibe el `projectId`
 * que el guard ya ha comprobado, y lo incluye en el filtro.
 */
export interface TaskRepository {
  insert(task: Task): Promise<void>;
  /** Página del proyecto con su total (`countDocuments` aparte). */
  list(projectId: Id, query: TaskListQuery): Promise<{ items: Task[]; total: number }>;
  /**
   * `$set` condicional (`_id`, `projectId`, `deletedAt: null`) de los campos indicados y de
   * `updatedAt`, leídos de la entidad, nunca del body (§4.1). `null` si no casa (eliminada).
   */
  saveChanges(task: Task, fields: readonly TaskEditableField[]): Promise<Task | null>;
  /** Igual, solo con `status` y `updatedAt`: no pisa una edición concurrente (§4.1). */
  saveStatus(task: Task): Promise<Task | null>;
  /** Fija `deletedAt` y `deletedBy` con un único `updateOne` condicional. `false` si no casa. */
  markDeleted(task: Task, deletedBy: Id, now: Date): Promise<boolean>;
  /**
   * **Única excepción al filtro de no eliminadas** (decisión de BE-F7 sobre D-25): cuenta todos
   * los documentos del proyecto, incluidas las eliminadas aún no purgadas, para la cuota. No
   * devuelve ni modifica ninguna tarea.
   */
  countForQuota(projectId: Id): Promise<number>;
}

/** Secuencia del `code` por proyecto (`counters`, §4.5). Admite huecos; nunca repite. */
export interface TaskCodeSequence {
  next(projectId: Id): Promise<number>;
}

export type TaskProjectRole = 'owner' | 'member';

/** Lo que `tasks` necesita saber del proyecto, **para un usuario dado**. */
export interface ProjectMembership {
  projectId: Id;
  role: TaskProjectRole;
  archived: boolean;
  key: string;
}

/**
 * Puerto entre contextos (§3.5): definido en `tasks` e implementado sobre el repositorio de
 * `projects` en la composición. Nunca carga un proyecto sin actor.
 */
export interface ProjectMembershipChecker {
  /** Rol, `archived` y `key` del proyecto para `userId`, o `null` si no existe o no es miembro. */
  membershipOf(projectId: Id, userId: Id): Promise<ProjectMembership | null>;
  /** Si `userId` es miembro del proyecto (comprobación de `assigneeId`). */
  isMember(projectId: Id, userId: Id): Promise<boolean>;
}
