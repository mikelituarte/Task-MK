// Lista paginada del backend: `{ data, meta }` (plan-frontend F2, tarea 1).
export interface PageMeta {
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
}

export interface Paginated<T> {
  readonly data: readonly T[];
  readonly meta: PageMeta;
}
