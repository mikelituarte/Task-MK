// Puerto del módulo tasks (plan-frontend F7, tarea 1; §3.1). Lo implementa `infrastructure` y lo
// inyecta un Context. Todas las operaciones fallan con AppError.
import type { Id, Paginated } from '@/shared/domain';

import type { TaskListQuery } from './filters';
import type { CreateTaskInput, Task, TaskChanges, TaskStatus } from './Task';

export interface TaskRepository {
  // 404 `PROJECT_NOT_FOUND` si no existe o no soy miembro. Permitido en archivados.
  list(projectId: Id, query: TaskListQuery): Promise<Paginated<Task>>;
  // 404 `TASK_NOT_FOUND` si no existe, está eliminada o es de un proyecto ajeno, sin distinguirlos.
  get(taskId: Id): Promise<Task>;
  create(projectId: Id, input: CreateTaskInput): Promise<Task>;
  update(taskId: Id, changes: TaskChanges): Promise<Task>;
  // Solo por su ruta: el estado nunca viaja en `update` (REQ-Z03).
  changeStatus(taskId: Id, status: TaskStatus): Promise<Task>;
  // Solo `owner` o autor; si no, 403.
  remove(taskId: Id): Promise<void>;
}
