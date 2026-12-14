import { z } from 'zod';

/**
 * Esquemas de entrada comunes (plan-backend §8.2). Todos `.strict()`: una clave desconocida,
 * incluidas las que empiezan por `$` o contienen `.`, da 400.
 */

export const emptyQuerySchema = z.object({}).strict();

/** IDs de ruta: 24 hexadecimales en minúsculas. */
export const objectIdSchema = z.string().regex(/^[0-9a-f]{24}$/);

/**
 * Entero de query entre `min` y `max`. Con el analizador simple llega como string, o como
 * array si se repite el parámetro: el array no es string y da 400.
 */
const boundedInt = (min: number, max: number, fallback: number) =>
  z
    .string()
    .regex(/^[0-9]{1,6}$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max))
    .default(fallback);

export const PAGE_MAX = 1000;
export const PAGE_SIZE_MAX = 100;
export const PAGE_SIZE_DEFAULT = 20;

/** `page` de 1 a 1000 (por defecto 1) y `pageSize` de 1 a 100 (por defecto 20). */
export const paginationQueryShape = {
  page: boundedInt(1, PAGE_MAX, 1),
  pageSize: boundedInt(1, PAGE_SIZE_MAX, PAGE_SIZE_DEFAULT),
};

export const paginationQuerySchema = z.object(paginationQueryShape).strict();

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/** Respuesta paginada `{ data, meta }` (§8.2), para los tests de contrato. */
export const paginatedResponseSchema = <T extends z.ZodType>(item: T) =>
  z
    .object({
      data: z.array(item),
      meta: z
        .object({
          page: z.number().int().min(1),
          pageSize: z.number().int().min(1),
          total: z.number().int().min(0),
        })
        .strict(),
    })
    .strict();
