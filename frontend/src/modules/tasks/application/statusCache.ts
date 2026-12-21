// Actualización optimista del estado de una tarea en la caché (plan-frontend F7, tarea 3). Solo toca
// la caché: no sabe de la UI, así que añadir drag & drop no cambiaría nada aquí.
//
// - Detalle: cambia `status`.
// - Tabla (cada página en caché): cambia `status` en su sitio, aunque haya filtro de estado, para que
//   las filas no salten. `meta.total` no cambia.
// - Kanban: la tarjeta sale de su columna (`total − 1`) y entra arriba en la de destino (`total + 1`)
//   si esa columna está en caché con los mismos filtros. La posición exacta la corrige la
//   invalidación al terminar.
import { hashKey, type InfiniteData, type QueryClient, type QueryKey } from '@tanstack/react-query';

import type { Id, Paginated } from '@/shared/domain';

import type { Task, TaskStatus } from '../domain';

import { boardFiltersOfKey, boardStatusOf, listKindOf, taskKeys } from './taskKeys';

type Board = InfiniteData<Paginated<Task>, number>;

export type CacheSnapshot = readonly (readonly [QueryKey, unknown])[];

export function snapshotTaskCaches(queryClient: QueryClient, projectId: Id, taskId: Id): CacheSnapshot {
  return [
    ...queryClient.getQueriesData({ queryKey: taskKeys.lists(projectId) }),
    ...queryClient.getQueriesData({ queryKey: taskKeys.detail(taskId) }),
  ];
}

export function restoreTaskCaches(queryClient: QueryClient, snapshot: CacheSnapshot): void {
  for (const [key, data] of snapshot) {
    queryClient.setQueryData(key, data);
  }
}

const boardContains = (board: Board, taskId: Id) =>
  board.pages.some((page) => page.data.some((task) => task.id === taskId));

function removeFromBoard(board: Board, taskId: Id): Board {
  return {
    ...board,
    pages: board.pages.map((page) => ({
      data: page.data.filter((task) => task.id !== taskId),
      meta: { ...page.meta, total: Math.max(0, page.meta.total - 1) },
    })),
  };
}

function addToBoard(board: Board, task: Task): Board {
  return {
    ...board,
    pages: board.pages.map((page, index) => ({
      data: index === 0 ? [task, ...page.data] : page.data,
      meta: { ...page.meta, total: page.meta.total + 1 },
    })),
  };
}

export function applyStatusChange(queryClient: QueryClient, projectId: Id, task: Task, status: TaskStatus): void {
  let moved: Task = { ...task, status };
  queryClient.setQueryData<Task>(taskKeys.detail(task.id), (current) => (current ? { ...current, status } : current));

  const entries = queryClient.getQueriesData<Paginated<Task> | Board>({ queryKey: taskKeys.lists(projectId) });
  // Filtros (como hash) de las columnas de las que sale la tarjeta.
  const sources = new Set<string>();

  for (const [key, data] of entries) {
    const kind = listKindOf(key);
    if (data === undefined || kind === undefined) {
      continue;
    }
    if (kind === 'table') {
      const page = data as Paginated<Task>;
      if (page.data.some((item) => item.id === task.id)) {
        queryClient.setQueryData<Paginated<Task>>(key, {
          ...page,
          data: page.data.map((item) => (item.id === task.id ? { ...item, status } : item)),
        });
      }
    } else if (boardStatusOf(key) !== status && boardContains(data as Board, task.id)) {
      const current = (data as Board).pages.flatMap((page) => page.data).find((item) => item.id === task.id);
      if (current) {
        moved = { ...current, status };
      }
      sources.add(hashKey([boardFiltersOfKey(key)]));
      queryClient.setQueryData<Board>(key, removeFromBoard(data as Board, task.id));
    }
  }

  for (const [key, data] of entries) {
    if (
      data !== undefined &&
      listKindOf(key) === 'board' &&
      boardStatusOf(key) === status &&
      sources.has(hashKey([boardFiltersOfKey(key)])) &&
      !boardContains(data as Board, task.id)
    ) {
      queryClient.setQueryData<Board>(key, addToBoard(data as Board, moved));
    }
  }
}
