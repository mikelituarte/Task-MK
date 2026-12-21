// Reglas de los campos y del listado de tareas (openapi.yaml y docs/backend/tasks.md). El backend
// decide: el frontend las repite para no provocar un 400 evitable.
export const TASK_TITLE_MIN = 3;
export const TASK_TITLE_MAX = 200;
export const TASK_DESCRIPTION_MAX = 10_000;
export const TASK_ESTIMATE_MAX = 1_000_000;

// Cuota de tareas por proyecto (plan-backend §8.5): solo para el mensaje de 422 `QUOTA_EXCEEDED`.
export const TASK_QUOTA = 10_000;

// `dueDate`: de `2000-01-01` a `2099-12-31`, ambos incluidos, como fecha del `input type="date"`.
export const DUE_DATE_MIN = '2000-01-01';
export const DUE_DATE_MAX = '2099-12-31';

// Búsqueda y paginación del listado.
export const SEARCH_MAX = 100;
export const PAGE_MAX = 1000;
export const PAGE_SIZE_MAX = 100;

// Identificador de un recurso del backend: 24 hexadecimales en minúsculas. Otro formato da 400.
export const RESOURCE_ID_PATTERN = /^[0-9a-f]{24}$/u;

export function isResourceId(value: string): boolean {
  return RESOURCE_ID_PATTERN.test(value);
}
