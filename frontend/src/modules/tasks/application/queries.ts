// Consultas del módulo tasks (plan-frontend F7, tarea 3).
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import type { Id, Paginated } from '@/shared/domain';

import { PAGE_MAX, type BoardFilters, type Task, type TaskFilters, type TaskStatus } from '../domain';

import { taskKeys } from './taskKeys';
import { useTasksDependencies } from './TasksContext';

// 30 segundos, como `projects`: sin intervalo ni tiempo real. Se vuelve a pedir al recuperar el foco.
export const TASKS_STALE_TIME_MS = 30 * 1000;

// Cada columna del Kanban pide el máximo del backend y «cargar más» avanza `page` (D-17, D-33).
export const BOARD_PAGE_SIZE = 100;

// Página de la tabla. Al cambiar de página o de filtros se mantiene la anterior hasta que llega la
// nueva.
export function useTasks(projectId: Id, filters: TaskFilters, enabled = true) {
  const { repository } = useTasksDependencies();
  return useQuery({
    queryKey: taskKeys.list(projectId, filters),
    queryFn: () => repository.list(projectId, filters),
    staleTime: TASKS_STALE_TIME_MS,
    placeholderData: keepPreviousData,
    enabled,
  });
}

// Siguiente página de una columna: mientras falten tarjetas por cargar y no se pase del máximo.
export function nextBoardPage(last: Paginated<Task>, pages: readonly Paginated<Task>[]): number | undefined {
  const loaded = pages.reduce((count, page) => count + page.data.length, 0);
  const next = last.meta.page + 1;
  return last.data.length > 0 && loaded < last.meta.total && next <= PAGE_MAX ? next : undefined;
}

// Una columna del Kanban: un estado con los demás filtros y el orden de la URL.
export function useBoardColumn(projectId: Id, status: TaskStatus, filters: BoardFilters, enabled = true) {
  const { repository } = useTasksDependencies();
  return useInfiniteQuery({
    queryKey: taskKeys.board(projectId, status, filters),
    queryFn: ({ pageParam }) =>
      repository.list(projectId, { ...filters, status, page: pageParam, pageSize: BOARD_PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: nextBoardPage,
    staleTime: TASKS_STALE_TIME_MS,
    enabled,
  });
}

export function useTask(taskId: Id) {
  const { repository } = useTasksDependencies();
  return useQuery({
    queryKey: taskKeys.detail(taskId),
    queryFn: () => repository.get(taskId),
    staleTime: TASKS_STALE_TIME_MS,
  });
}
