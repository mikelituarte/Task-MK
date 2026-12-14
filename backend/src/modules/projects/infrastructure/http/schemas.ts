import { z } from 'zod';

import { objectIdSchema, paginatedResponseSchema } from '#src/shared/infrastructure/http/schemas.js';

import {
  PROJECT_DESCRIPTION_MAX_LENGTH,
  PROJECT_KEY_PATTERN,
  PROJECT_NAME_MAX_LENGTH,
  PROJECT_NAME_MIN_LENGTH,
  PROJECT_ROLES,
} from '#src/modules/projects/domain/Project.js';

/**
 * Esquemas de `projects` (plan-backend §8.1 y §8.2). Entradas `.strict()` (REQ-Z03); los de
 * respuesta los usan los tests de contrato.
 */

export const projectParamsSchema = z.object({ projectId: objectIdSchema }).strict();

export type ProjectParams = z.infer<typeof projectParamsSchema>;

/** `name` y `description` se recortan antes de validar las longitudes. */
const name = z.string().trim().min(PROJECT_NAME_MIN_LENGTH).max(PROJECT_NAME_MAX_LENGTH);
const description = z.string().trim().max(PROJECT_DESCRIPTION_MAX_LENGTH);

/** `key` sin recortar ni convertir: minúsculas o espacios dan 400. */
export const createProjectBodySchema = z
  .object({ key: z.string().regex(PROJECT_KEY_PATTERN), name, description: description.optional() })
  .strict();

export type CreateProjectBody = z.infer<typeof createProjectBodySchema>;

/** Solo `name` y `description`, al menos uno. `{}` da 400 (decisión de BE-F5). */
export const updateProjectBodySchema = z
  .object({ name: name.optional(), description: description.optional() })
  .strict()
  .refine((body) => body.name !== undefined || body.description !== undefined, {
    message: 'Indica al menos un campo que modificar',
  });

export type UpdateProjectBody = z.infer<typeof updateProjectBodySchema>;

const isoDate = z.iso.datetime();

/** `email` solo si el actor es `owner`: con un `member`, la clave no existe. */
export const projectMemberResponseSchema = z
  .object({
    userId: objectIdSchema,
    name: z.string(),
    role: z.enum(PROJECT_ROLES),
    email: z.string().optional(),
  })
  .strict();

export const projectResponseSchema = z
  .object({
    id: objectIdSchema,
    key: z.string().regex(PROJECT_KEY_PATTERN),
    name: z.string(),
    description: z.string(),
    createdBy: objectIdSchema,
    members: z.array(projectMemberResponseSchema),
    archived: z.boolean(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

export const projectListResponseSchema = paginatedResponseSchema(projectResponseSchema);

export type ProjectDto = z.infer<typeof projectResponseSchema>;
export type ProjectMemberDto = z.infer<typeof projectMemberResponseSchema>;
