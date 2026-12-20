import { z } from 'zod';

import {
  objectIdSchema,
  paginatedResponseSchema,
  paginationQueryShape,
} from '#src/shared/infrastructure/http/schemas.js';

import { TASK_SORT_FIELDS, type TaskSort, type TaskSortField } from '#src/modules/tasks/domain/ports.js';
import {
  TASK_DESCRIPTION_MAX_LENGTH,
  TASK_DUE_DATE_MAX,
  TASK_DUE_DATE_MIN,
  TASK_ESTIMATE_MAX,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TITLE_MAX_LENGTH,
  TASK_TITLE_MIN_LENGTH,
  TASK_TYPES,
} from '#src/modules/tasks/domain/Task.js';

/**
 * Esquemas de `tasks` (plan-backend §8.1 y §8.2). Entradas `.strict()`: una clave desconocida,
 * también las que empiezan por `$` o contienen `.`, da 400 (REQ-Z03, REQ-Z08). Los de respuesta
 * los usan los tests de contrato.
 */

export const projectTasksParamsSchema = z.object({ projectId: objectIdSchema }).strict();
export type ProjectTasksParams = z.infer<typeof projectTasksParamsSchema>;

export const taskParamsSchema = z.object({ taskId: objectIdSchema }).strict();
export type TaskParams = z.infer<typeof taskParamsSchema>;

/** `title` y `description` se recortan antes de validar las longitudes (decisión de BE-F7). */
const title = z.string().trim().min(TASK_TITLE_MIN_LENGTH).max(TASK_TITLE_MAX_LENGTH);
const description = z.string().trim().max(TASK_DESCRIPTION_MAX_LENGTH);
const status = z.enum(TASK_STATUSES);
const priority = z.enum(TASK_PRIORITIES);
const type = z.enum(TASK_TYPES);

/**
 * `dueDate` (D-47, decisión de BE-F7): instante ISO 8601 en UTC con `Z` (un desplazamiento como
 * `+02:00` da 400), fecha de calendario real, entre 2000-01-01 (incluido) y 2100-01-01 (excluido).
 * Se admiten fechas pasadas.
 */
const dueDate = z.iso
  .datetime()
  .refine((value) => new Date(value).toISOString().slice(0, 10) === value.slice(0, 10), {
    message: 'Fecha no válida',
  })
  .transform((value) => new Date(value))
  .refine((date) => date >= TASK_DUE_DATE_MIN && date < TASK_DUE_DATE_MAX, {
    message: 'Fecha fuera del rango permitido',
  });

/** Entero JSON de 0 a 1 000 000: `1.5`, `-1`, `"3"` y `1e308` dan 400. */
const estimate = z.number().int().min(0).max(TASK_ESTIMATE_MAX);

/** Alta: `null` en `assigneeId`, `dueDate` y `estimate` equivale a no indicarlos. */
export const createTaskBodySchema = z
  .object({
    title,
    type,
    description: description.optional(),
    priority: priority.optional(),
    assigneeId: objectIdSchema.nullable().optional(),
    dueDate: dueDate.nullable().optional(),
    estimate: estimate.nullable().optional(),
  })
  .strict();
export type CreateTaskBody = z.infer<typeof createTaskBodySchema>;

/**
 * Edición: solo la lista cerrada, al menos un campo (`{}` da 400). `null` vacía `assigneeId`,
 * `dueDate` y `estimate`; `""` vacía `description` (D-17). `status`, `projectId`, `reporterId`,
 * `code`, `deletedAt`… dan 400 (REQ-Z03).
 */
export const updateTaskBodySchema = z
  .object({
    title: title.optional(),
    description: description.optional(),
    priority: priority.optional(),
    type: type.optional(),
    assigneeId: objectIdSchema.nullable().optional(),
    dueDate: dueDate.nullable().optional(),
    estimate: estimate.nullable().optional(),
  })
  .strict()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Indica al menos un campo que modificar',
  });
export type UpdateTaskBody = z.infer<typeof updateTaskBodySchema>;

export const changeTaskStatusBodySchema = z.object({ status }).strict();
export type ChangeTaskStatusBody = z.infer<typeof changeTaskStatusBodySchema>;

const SORT_VALUES = [...TASK_SORT_FIELDS, ...TASK_SORT_FIELDS.map((field) => `-${field}` as const)] as const;

/** `sort` de la lista cerrada, con `-` opcional (§8.2). */
const sort = z
  .enum(SORT_VALUES)
  .transform((value): TaskSort =>
    value.startsWith('-')
      ? { field: value.slice(1) as TaskSortField, direction: 'desc' }
      : { field: value as TaskSortField, direction: 'asc' },
  );

/**
 * Query del listado. Con el analizador simple, un filtro repetido llega como array y uno con
 * forma de objeto (`status[$ne]`) como clave literal: los dos dan 400 (REQ-Z08). `q` tiene como
 * mucho 100 caracteres y, tras recortar, al menos uno.
 */
export const listTasksQuerySchema = z
  .object({
    status: status.optional(),
    priority: priority.optional(),
    type: type.optional(),
    assigneeId: objectIdSchema.optional(),
    q: z.string().max(100).trim().min(1).optional(),
    sort: sort.optional(),
    ...paginationQueryShape,
  })
  .strict();
export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;

const isoDate = z.iso.datetime();

/** DTO `Task` (§8.2): todos los campos siempre presentes; vacíos con `null` o `""` (D-17). */
export const taskResponseSchema = z
  .object({
    id: objectIdSchema,
    projectId: objectIdSchema,
    code: z.string().regex(/^[A-Z]{2,6}-[1-9][0-9]*$/),
    title: z.string(),
    description: z.string(),
    status,
    priority,
    type,
    assigneeId: objectIdSchema.nullable(),
    reporterId: objectIdSchema,
    dueDate: isoDate.nullable(),
    estimate: z.number().int().min(0).nullable(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

export const taskListResponseSchema = paginatedResponseSchema(taskResponseSchema);

export type TaskDto = z.infer<typeof taskResponseSchema>;
