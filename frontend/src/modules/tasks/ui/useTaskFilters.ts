// Filtros, orden y página de la URL (D-02): la única fuente. Se leen normalizados (los inválidos se
// descartan, ver `domain/filters.ts`) y se escriben siempre desde valores normalizados, así que lo
// que sobre en la URL desaparece con el primer cambio.
//
// - Un cambio de filtro, orden o tamaño de página vuelve a la página 1.
// - La búsqueda sustituye la entrada del historial (`replace`); los demás cambios añaden una.
import { useCallback, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

import type { Paginated } from '@/shared/domain';
import { totalPagesOf } from '@/shared/ui/Pagination';

import {
  DEFAULT_TASK_FILTERS,
  parseTaskFilters,
  taskFiltersToEntries,
  withFilterChange,
  type TaskFilters,
} from '../domain';

type FilterChange = Partial<Omit<TaskFilters, 'page'>>;

export function useTaskFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => parseTaskFilters(searchParams), [searchParams]);

  const write = useCallback(
    (update: (current: TaskFilters) => TaskFilters, replace = false) =>
      void setSearchParams((params) => new URLSearchParams(taskFiltersToEntries(update(parseTaskFilters(params)))), {
        replace,
      }),
    [setSearchParams],
  );

  const change = useCallback((next: FilterChange) => write((current) => withFilterChange(current, next)), [write]);
  const setSearch = useCallback(
    (q: string | undefined) => write((current) => withFilterChange(current, { q }), true),
    [write],
  );
  const setPage = useCallback(
    (page: number, replace = false) => write((current) => ({ ...current, page }), replace),
    [write],
  );
  // Quita los filtros y la búsqueda; conserva el orden y el tamaño de página.
  const clear = useCallback(
    () => write((current) => ({ ...DEFAULT_TASK_FILTERS, sort: current.sort, pageSize: current.pageSize })),
    [write],
  );

  return { filters, change, setSearch, setPage, clear };
}

interface PagedQuery {
  readonly data: Paginated<unknown> | undefined;
  readonly isPlaceholderData: boolean;
}

// Página fuera de rango (vacía con elementos): se sustituye en la URL por la última con datos.
export function useClampToLastPage(page: number, query: PagedQuery, setPage: (page: number, replace: boolean) => void) {
  const result = query.isPlaceholderData ? undefined : query.data;
  const lastPage = result ? totalPagesOf(result.meta.total, result.meta.pageSize) : 1;
  const outOfRange = result !== undefined && result.data.length === 0 && result.meta.total > 0 && page > lastPage;
  useEffect(() => {
    if (outOfRange) {
      setPage(lastPage, true);
    }
  }, [outOfRange, lastPage, setPage]);
}
