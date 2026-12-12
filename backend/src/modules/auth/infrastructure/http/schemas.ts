import { z } from 'zod';

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '#src/modules/auth/domain/PasswordPolicy.js';
import { NAME_MAX_LENGTH, NAME_MIN_LENGTH } from '#src/modules/auth/domain/User.js';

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

/** Token de alta o recuperación. El formato no se valida aquí: uno desconocido da 422, no 400 (D-38). */
const accountToken = z.string().min(1).max(256);

/** Longitud de la política (D-05): el resto de reglas, en el caso de uso. */
const newPassword = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

/** Sin `email`: sale siempre del token. Enviarlo da 400 por `.strict()`. */
export const registerBodySchema = z
  .object({
    token: accountToken,
    name: z.string().trim().min(NAME_MIN_LENGTH).max(NAME_MAX_LENGTH),
    password: newPassword,
  })
  .strict();

export type RegisterBody = z.infer<typeof registerBodySchema>;

export const previewBodySchema = z.object({ token: accountToken }).strict();

export type PreviewBody = z.infer<typeof previewBodySchema>;

export const changePasswordBodySchema = z
  .object({ currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH), newPassword })
  .strict();

export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;

export const resetPasswordBodySchema = z.object({ token: accountToken, password: newPassword }).strict();

export type ResetPasswordBody = z.infer<typeof resetPasswordBodySchema>;

export const previewResponseSchema = z.object({ email: z.string() }).strict();

export const registerResponseSchema = loginResponseSchema;
