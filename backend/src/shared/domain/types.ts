/** Identificador de entidad expuesto fuera del adaptador (`_id` nunca sale de él). */
export type Id = string;

export interface PageRequest {
  page: number;
  pageSize: number;
}

/** Listado paginado: `{ data, meta }` (plan-backend §8.2). */
export interface Paginated<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number };
}
