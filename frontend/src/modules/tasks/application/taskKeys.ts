// Query keys del módulo tasks (plan-frontend §3.4 y F7, tarea 3).
//
// Todas las listas de un proyecto cuelgan de `lists(projectId)`: las páginas de la tabla
// (`list`) y las columnas del Kanban (`board`). Invalidar `lists(projectId)` las arrastra todas. El
// detalle va aparte, por ID, porque la ruta de una tarea no lleva el proyecto.
import type { Id } from '@/shared/domain';

import type { BoardFilters, TaskListQuery, TaskStatus } from '../domain';

export const taskKeys = {
  all: ['tasks'] as const,
  lists: (projectId: Id) => [...taskKeys.all, 'list', projectId] as const,
  list: (projectId: Id, query: TaskListQuery) => [...taskKeys.lists(projectId), 'table', query] as const,
  board: (projectId: Id, status: TaskStatus, filters: BoardFilters) =>
    [...taskKeys.lists(projectId), 'board', status, filters] as const,
  details: () => [...taskKeys.all, 'detail'] as const,
  detail: (taskId: Id) => [...taskKeys.details(), taskId] as const,
};

// Posiciones dentro de una clave de `lists(projectId)`: `['tasks', 'list', projectId, kind, …]`.
const KIND = 3;
const BOARD_STATUS = 4;
const BOARD_FILTERS = 5;

export type ListKind = 'table' | 'board';

export function listKindOf(key: readonly unknown[]): ListKind | undefined {
  const kind = key[KIND];
  return kind === 'table' || kind === 'board' ? kind : undefined;
}

export function boardStatusOf(key: readonly unknown[]): unknown {
  return key[BOARD_STATUS];
}

export function boardFiltersOfKey(key: readonly unknown[]): unknown {
  return key[BOARD_FILTERS];
}
