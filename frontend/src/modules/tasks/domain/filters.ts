// Filtros, orden y página del listado de tareas (plan-frontend F7, tarea 4; D-02).
//
// La URL es la única fuente. Al leerla, un valor inválido se descarta sin llegar al backend, que
// respondería 400 (REQ-Z08): valores fuera de su lista, `assigneeId` mal formado, `page` o `pageSize`
// fuera de rango, `q` vacío o de más de 100 caracteres y **cualquier parámetro repetido** (el backend
// rechaza los arrays). Las claves desconocidas se ignoran: la consulta se construye solo desde aquí.
import type { Id } from '@/shared/domain';

import { PAGE_MAX, PAGE_SIZE_MAX, isResourceId, SEARCH_MAX } from './rules';
import { isTaskPriority, isTaskStatus, isTaskType, type TaskPriority, type TaskStatus, type TaskType } from './Task';

export const TASK_SORT_FIELDS = ['createdAt', 'updatedAt', 'dueDate', 'priority', 'status'] as const;
export type TaskSortField = (typeof TASK_SORT_FIELDS)[number];
export type TaskSort = TaskSortField | `-${TaskSortField}`;

export const TASK_SORTS: readonly TaskSort[] = TASK_SORT_FIELDS.flatMap((field) => [`-${field}` as const, field]);

export const DEFAULT_SORT: TaskSort = '-createdAt';
export const DEFAULT_PAGE_SIZE = 20;
// Tamaños que ofrece la tabla. La URL admite cualquiera de 1 a 100.
export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

// Filtros que acota el backend. Sin «sin asignar»: el backend no tiene ese valor.
export interface TaskFilterValues {
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly type?: TaskType;
  readonly assigneeId?: Id;
  // Ya recortado, de 1 a 100 caracteres.
  readonly q?: string;
}

export interface TaskFilters extends TaskFilterValues {
  readonly sort: TaskSort;
  readonly page: number;
  readonly pageSize: number;
}

// Filtros de una columna del Kanban: sin estado (lo fija la columna) ni página.
export type BoardFilters = Omit<TaskFilterValues, 'status'> & { readonly sort: TaskSort };

// Lo que el adaptador envía al backend. Solo claves con valor válido.
export interface TaskListQuery extends TaskFilterValues {
  readonly sort: TaskSort;
  readonly page: number;
  readonly pageSize: number;
}

export const DEFAULT_TASK_FILTERS: TaskFilters = { sort: DEFAULT_SORT, page: 1, pageSize: DEFAULT_PAGE_SIZE };

// Lectura de parámetros: `URLSearchParams` lo cumple.
export interface SearchParamsReader {
  getAll(name: string): string[];
}

export function isTaskSort(value: unknown): value is TaskSort {
  return typeof value === 'string' && (TASK_SORTS as readonly string[]).includes(value);
}

// Normaliza `q`: recortado, de 1 a 100 caracteres. `undefined` si no vale.
export function normalizeSearch(value: string): string | undefined {
  if (value.length > SEARCH_MAX) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function parseBoundedInt(value: string, max: number): number | undefined {
  if (!/^[1-9][0-9]{0,3}$/u.test(value)) {
    return undefined;
  }
  const number = Number(value);
  return number <= max ? number : undefined;
}

export function parseTaskFilters(params: SearchParamsReader): TaskFilters {
  // Un único valor; repetido o ausente, nada.
  const single = (name: string): string | undefined => {
    const values = params.getAll(name);
    return values.length === 1 ? values[0] : undefined;
  };
  const status = single('status');
  const priority = single('priority');
  const type = single('type');
  const assigneeId = single('assigneeId');
  const q = single('q');
  const sort = single('sort');
  const page = single('page');
  const pageSize = single('pageSize');

  const filters: { -readonly [K in keyof TaskFilters]: TaskFilters[K] } = {
    sort: isTaskSort(sort) ? sort : DEFAULT_SORT,
    page: (page === undefined ? undefined : parseBoundedInt(page, PAGE_MAX)) ?? 1,
    pageSize: (pageSize === undefined ? undefined : parseBoundedInt(pageSize, PAGE_SIZE_MAX)) ?? DEFAULT_PAGE_SIZE,
  };
  if (isTaskStatus(status)) {
    filters.status = status;
  }
  if (isTaskPriority(priority)) {
    filters.priority = priority;
  }
  if (isTaskType(type)) {
    filters.type = type;
  }
  if (assigneeId !== undefined && isResourceId(assigneeId)) {
    filters.assigneeId = assigneeId;
  }
  const search = q === undefined ? undefined : normalizeSearch(q);
  if (search !== undefined) {
    filters.q = search;
  }
  return filters;
}

// Parámetros de la URL: solo los que no tienen su valor por defecto, en un orden fijo.
export function taskFiltersToEntries(filters: TaskFilters): [string, string][] {
  const entries: [string, string][] = [];
  const add = (name: string, value: string | undefined) => {
    if (value !== undefined) {
      entries.push([name, value]);
    }
  };
  add('status', filters.status);
  add('priority', filters.priority);
  add('type', filters.type);
  add('assigneeId', filters.assigneeId);
  add('q', filters.q);
  add('sort', filters.sort === DEFAULT_SORT ? undefined : filters.sort);
  add('pageSize', filters.pageSize === DEFAULT_PAGE_SIZE ? undefined : String(filters.pageSize));
  add('page', filters.page === 1 ? undefined : String(filters.page));
  return entries;
}

// Cambio de filtros u orden: vuelve a la página 1 (la página anterior puede no existir).
export function withFilterChange(filters: TaskFilters, change: Partial<Omit<TaskFilters, 'page'>>): TaskFilters {
  const next: Record<string, unknown> = { ...filters, ...change, page: 1 };
  // Una clave con `undefined` se quita: así el filtro desaparece de la URL.
  for (const [name, value] of Object.entries(next)) {
    if (value === undefined) {
      delete next[name];
    }
  }
  return next as unknown as TaskFilters;
}

export function boardFiltersOf(filters: TaskFilters): BoardFilters {
  const board: { -readonly [K in keyof BoardFilters]: BoardFilters[K] } = { sort: filters.sort };
  if (filters.priority !== undefined) {
    board.priority = filters.priority;
  }
  if (filters.type !== undefined) {
    board.type = filters.type;
  }
  if (filters.assigneeId !== undefined) {
    board.assigneeId = filters.assigneeId;
  }
  if (filters.q !== undefined) {
    board.q = filters.q;
  }
  return board;
}

export function hasActiveFilters(filters: TaskFilterValues): boolean {
  return (
    filters.status !== undefined ||
    filters.priority !== undefined ||
    filters.type !== undefined ||
    filters.assigneeId !== undefined ||
    filters.q !== undefined
  );
}
