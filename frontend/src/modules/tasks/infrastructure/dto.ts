// DTO del módulo tasks con Zod (plan-frontend F7, tarea 2; openapi.yaml). Sin `.strict()`: se
// toleran campos añadidos (D-08). Ninguno espera `_id`, `deletedAt` ni `deletedBy` (REQ-Z04).
// `description` llega siempre como string y `assigneeId`, `dueDate` y `estimate` siempre, con
// `null` si no tienen valor (D-17); ausente también se tolera (D-08).
import { z } from 'zod';

import { TASK_PRIORITIES, TASK_STATUSES, TASK_TYPES } from '../domain';

const id = z.string().regex(/^[0-9a-f]{24}$/u);
const isoDate = z.iso.datetime({ offset: true });

export const taskDto = z.object({
  id,
  projectId: id,
  code: z.string().min(1),
  title: z.string(),
  description: z.string().nullish(),
  status: z.enum(TASK_STATUSES),
  priority: z.enum(TASK_PRIORITIES),
  type: z.enum(TASK_TYPES),
  assigneeId: id.nullish(),
  reporterId: id,
  dueDate: isoDate.nullish(),
  estimate: z.number().int().min(0).nullish(),
  createdAt: isoDate,
  updatedAt: isoDate,
});

export const taskPageDto = z.object({
  data: z.array(taskDto),
  meta: z.object({
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0),
  }),
});

export type TaskDto = z.infer<typeof taskDto>;
export type TaskPageDto = z.infer<typeof taskPageDto>;
