// Mutaciones del módulo tasks (plan-frontend F7, tarea 3).
//
// - Crear y editar escriben la tarea devuelta en su detalle e invalidan las listas del proyecto.
// - Eliminar espera a que la UI salga del panel (`onDeleted`, p. ej. `navigate`), quita el detalle e
//   invalida las listas.
// - Cambiar de estado: **un único hook** para tabla, Kanban y panel, con actualización optimista,
//   rollback ante cualquier error e invalidación al terminar.
// - Errores «desfasados»: un 404 `TASK_NOT_FOUND` invalida el detalle y las listas; un 404 de
//   proyecto, un 403 `FORBIDDEN` (el rol puede haber cambiado) o un 422 `PROJECT_ARCHIVED`
//   invalidan el proyecto con `invalidateAfterProjectError`. La UI muestra el mensaje.
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { invalidateAfterProjectError } from '@/modules/projects';
import { isAppError, type Id } from '@/shared/domain';

import { TASK_ERROR_CODES, type CreateTaskInput, type Task, type TaskChanges, type TaskStatus } from '../domain';

import { applyStatusChange, restoreTaskCaches, snapshotTaskCaches, type CacheSnapshot } from './statusCache';
import { taskKeys } from './taskKeys';
import { useTasksDependencies } from './TasksContext';

function storeTask(queryClient: QueryClient, task: Task): Promise<void> {
  queryClient.setQueryData(taskKeys.detail(task.id), task);
  return queryClient.invalidateQueries({ queryKey: taskKeys.lists(task.projectId) });
}

export async function invalidateAfterTaskError(
  queryClient: QueryClient,
  projectId: Id,
  taskId: Id | undefined,
  error: unknown,
): Promise<void> {
  if (!isAppError(error)) {
    return;
  }
  if (error.code === TASK_ERROR_CODES.taskNotFound) {
    await Promise.all([
      taskId === undefined ? Promise.resolve() : queryClient.invalidateQueries({ queryKey: taskKeys.detail(taskId) }),
      queryClient.invalidateQueries({ queryKey: taskKeys.lists(projectId) }),
    ]);
    return;
  }
  await invalidateAfterProjectError(queryClient, projectId, error);
}

export function useCreateTask(projectId: Id) {
  const { repository } = useTasksDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTaskInput) => repository.create(projectId, input),
    onSuccess: (task) => storeTask(queryClient, task),
    onError: (error) => invalidateAfterTaskError(queryClient, projectId, undefined, error),
  });
}

export function useUpdateTask(projectId: Id, taskId: Id) {
  const { repository } = useTasksDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: TaskChanges) => repository.update(taskId, changes),
    onSuccess: (task) => storeTask(queryClient, task),
    onError: (error) => invalidateAfterTaskError(queryClient, projectId, taskId, error),
  });
}

interface DeleteTaskOptions {
  // Sale del panel antes de tocar la caché que lee (el `navigate` del data router es asíncrono).
  readonly onDeleted?: () => Promise<void> | void;
}

export function useDeleteTask(projectId: Id, taskId: Id, { onDeleted }: DeleteTaskOptions = {}) {
  const { repository } = useTasksDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => repository.remove(taskId),
    onSuccess: async () => {
      await onDeleted?.();
      queryClient.removeQueries({ queryKey: taskKeys.detail(taskId) });
      await queryClient.invalidateQueries({ queryKey: taskKeys.lists(projectId) });
    },
    onError: (error) => invalidateAfterTaskError(queryClient, projectId, taskId, error),
  });
}

export interface ChangeTaskStatusInput {
  readonly task: Task;
  readonly status: TaskStatus;
}

export const changeStatusMutationKey = (projectId: Id) => [...taskKeys.all, 'changeStatus', projectId] as const;

interface ChangeTaskStatusOptions {
  // Se llama aunque el componente que lanzó el cambio ya no esté montado (p. ej. una tarjeta que ha
  // cambiado de columna).
  readonly onError?: (error: unknown) => void;
}

// Único hook de cambio de estado (plan-frontend F7): lo usan la tabla, el Kanban y el panel.
export function useChangeTaskStatus(projectId: Id, { onError }: ChangeTaskStatusOptions = {}) {
  const { repository } = useTasksDependencies();
  const queryClient = useQueryClient();
  const mutationKey = changeStatusMutationKey(projectId);

  return useMutation<Task, unknown, ChangeTaskStatusInput, { snapshot: CacheSnapshot }>({
    mutationKey,
    mutationFn: ({ task, status }) => repository.changeStatus(task.id, status),
    onMutate: async ({ task, status }) => {
      // Una respuesta en vuelo no debe pisar el cambio optimista.
      await Promise.all([
        queryClient.cancelQueries({ queryKey: taskKeys.lists(projectId) }),
        queryClient.cancelQueries({ queryKey: taskKeys.detail(task.id) }),
      ]);
      const snapshot = snapshotTaskCaches(queryClient, projectId, task.id);
      applyStatusChange(queryClient, projectId, task, status);
      return { snapshot };
    },
    onSuccess: (task) => {
      queryClient.setQueryData(taskKeys.detail(task.id), task);
    },
    onError: (error, { task }, result) => {
      if (result) {
        restoreTaskCaches(queryClient, result.snapshot);
      }
      onError?.(error);
      return invalidateAfterTaskError(queryClient, projectId, task.id, error);
    },
    onSettled: (_data, _error, { task }) => {
      // Con varios cambios seguidos, solo el último invalida: así no parpadean los intermedios.
      if (queryClient.isMutating({ mutationKey }) > 1) {
        return undefined;
      }
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: taskKeys.lists(projectId) }),
        queryClient.invalidateQueries({ queryKey: taskKeys.detail(task.id) }),
      ]);
    },
  });
}
