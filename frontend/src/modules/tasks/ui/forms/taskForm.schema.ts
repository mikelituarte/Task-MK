// Esquema del formulario de tarea (plan-frontend F7, tarea 5; openapi.yaml). El backend decide: el
// formulario repite sus reglas para no provocar un 400 evitable.
//
// - `title` de 3 a 200 y `description` hasta 10 000, ambos **tras recortar**.
// - `dueDate`: fecha real del `input type="date"` entre 2000-01-01 y 2099-12-31; vacía, `null`.
// - `estimate`: entero de 0 a 1 000 000 escrito como texto; vacío, `null`.
// - `assigneeId`: un miembro, un antiguo miembro que ya estaba asignado (D-34) o «sin asignar».
import { z } from 'zod';

import {
  DEFAULT_PRIORITY,
  DEFAULT_TYPE,
  dueDateFromInput,
  dueDateToInput,
  isValidDueDateInput,
  TASK_DESCRIPTION_MAX,
  TASK_ESTIMATE_MAX,
  TASK_PRIORITIES,
  TASK_TITLE_MAX,
  TASK_TITLE_MIN,
  TASK_TYPES,
  type CreateTaskInput,
  type Task,
  type TaskFormValues,
} from '../../domain';
import { UNASSIGNED } from '../components/options';
import { tasksTexts } from '../texts';

const v = tasksTexts.validation;

export const taskFormSchema = z.object({
  title: z.string().trim().min(TASK_TITLE_MIN, v.titleTooShort).max(TASK_TITLE_MAX, v.titleTooLong),
  description: z.string().trim().max(TASK_DESCRIPTION_MAX, v.descriptionTooLong),
  priority: z.enum(TASK_PRIORITIES),
  type: z.enum(TASK_TYPES),
  assigneeId: z.string(),
  dueDate: z.string().refine((value) => value === '' || isValidDueDateInput(value), v.dueDateInvalid),
  estimate: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || (/^\d{1,7}$/u.test(value) && Number(value) <= TASK_ESTIMATE_MAX),
      v.estimateInvalid,
    ),
});

export type TaskFormInput = z.input<typeof taskFormSchema>;
export type TaskFormOutput = z.output<typeof taskFormSchema>;

export const TASK_FORM_FIELDS = [
  'title',
  'description',
  'priority',
  'type',
  'assigneeId',
  'dueDate',
  'estimate',
] as const;

export function emptyTaskForm(): TaskFormInput {
  return {
    title: '',
    description: '',
    priority: DEFAULT_PRIORITY,
    type: DEFAULT_TYPE,
    assigneeId: UNASSIGNED,
    dueDate: '',
    estimate: '',
  };
}

export function taskToForm(task: Task): TaskFormInput {
  return {
    title: task.title,
    description: task.description ?? '',
    priority: task.priority,
    type: task.type,
    assigneeId: task.assigneeId ?? UNASSIGNED,
    dueDate: task.dueDate ? dueDateToInput(task.dueDate) : '',
    estimate: task.estimate === undefined ? '' : String(task.estimate),
  };
}

// Valores normalizados: vacíos como `""` o `null`, fecha como medianoche UTC (D-37).
export function toTaskValues(output: TaskFormOutput): TaskFormValues {
  return {
    title: output.title,
    description: output.description,
    priority: output.priority,
    type: output.type,
    assigneeId: output.assigneeId === UNASSIGNED ? null : output.assigneeId,
    dueDate: output.dueDate === '' ? null : dueDateFromInput(output.dueDate),
    estimate: output.estimate === '' ? null : Number(output.estimate),
  };
}

// Alta: sin vacíos y sin `status`, `projectId`, `reporterId` ni `code` (REQ-Z03).
export function toCreateInput(values: TaskFormValues): CreateTaskInput {
  return {
    title: values.title,
    type: values.type,
    priority: values.priority,
    ...(values.description === '' ? {} : { description: values.description }),
    ...(values.assigneeId === null ? {} : { assigneeId: values.assigneeId }),
    ...(values.dueDate === null ? {} : { dueDate: values.dueDate }),
    ...(values.estimate === null ? {} : { estimate: values.estimate }),
  };
}
