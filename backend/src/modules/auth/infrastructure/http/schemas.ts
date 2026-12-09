import { z } from 'zod';

/**
 * Esquemas de entrada y de respuesta de `auth` (plan-backend §8.1). Todos `.strict()`:
 * una clave desconocida da 400. Los de respuesta los usan los tests de contrato.
 */

export const emptyQuerySchema = z.object({}).strict();

/** La política (15 a 128) se aplica al crear la contraseña; aquí solo se acota el coste del hash. */
export const loginBodySchema = z
  .object({
    email: z.email().max(254),
    password: z.string().min(1).max(128),
  })
  .strict();

export type LoginBody = z.infer<typeof loginBodySchema>;

export const userResponseSchema = z.object({ id: z.string(), email: z.string(), name: z.string() }).strict();

export const csrfResponseSchema = z.object({ csrfToken: z.string().min(1) }).strict();

export const loginResponseSchema = z.object({ user: userResponseSchema, csrfToken: z.string().min(1) }).strict();
