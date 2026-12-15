// DTO del módulo projects con Zod (plan-frontend F5, tarea 2; openapi.yaml). Sin `.strict()`: se
// toleran campos añadidos (D-08). Ninguno espera `_id`, `__v`, `passwordHash` ni `deletedAt`
// (REQ-Z04). Solo se valida lo que la UI usa y su forma; las longitudes las decide el backend.
import { z } from 'zod';

const id = z.string().regex(/^[0-9a-f]{24}$/u);
const role = z.enum(['owner', 'member']);
const isoDate = z.iso.datetime({ offset: true });

export const projectMemberDto = z.object({
  userId: id,
  name: z.string(),
  role,
  // La clave no existe si quien pide no es `owner` (SEC-017). `null` también se tolera.
  email: z.string().min(1).nullish(),
});

export const projectDto = z.object({
  id,
  key: z.string().min(1),
  name: z.string(),
  // Siempre string según el contrato; ausente o `null` también se toleran (D-08).
  description: z.string().nullish(),
  createdBy: id,
  members: z.array(projectMemberDto),
  archived: z.boolean(),
  createdAt: isoDate,
  updatedAt: isoDate,
});

export const pageMetaDto = z.object({
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
});

export const projectPageDto = z.object({
  data: z.array(projectDto),
  meta: pageMetaDto,
});

export type ProjectDto = z.infer<typeof projectDto>;
export type ProjectMemberDto = z.infer<typeof projectMemberDto>;
export type ProjectPageDto = z.infer<typeof projectPageDto>;
