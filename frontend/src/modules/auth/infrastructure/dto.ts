// DTO del módulo auth con Zod (plan-frontend F4, tarea 2; openapi.yaml). Sin `.strict()`: se
// toleran campos añadidos (D-08). Ninguno espera `passwordHash`, `deletedAt`, `_id` ni `tokenHash`.
import { z } from 'zod';

export const userDto = z.object({
  id: z.string().regex(/^[0-9a-f]{24}$/u),
  email: z.string().min(1),
  name: z.string(),
});

// Respuesta de login y registro: el `csrfToken` está vinculado a la sesión nueva.
export const sessionStartDto = z.object({
  user: userDto,
  csrfToken: z.string().min(1),
});

export const invitePreviewDto = z.object({
  email: z.string().min(1),
});

export type UserDto = z.infer<typeof userDto>;
