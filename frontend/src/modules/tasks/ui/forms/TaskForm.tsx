// Formulario de tarea para el alta (en un `Dialog`) y la edición (en el panel) (plan-frontend F7,
// tarea 5).
//
// - La descripción lleva el aviso de no pegar credenciales (SEC-051).
// - La edición envía solo los campos que cambian; sin cambios, «Guardar» está desactivado y no hay
//   petición (`{}` da 400). Un asignado que ya no es miembro se conserva si no se toca (D-34).
// - Un 422 `ASSIGNEE_NOT_MEMBER` se muestra en el campo; los `details` de un 400, en sus campos; el
//   resto (archivado, cuota, 403, 404…), como mensaje del formulario.
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import type { Project } from '@/modules/projects';
import { Button } from '@/shared/ui/button';
import { FormField, FormTextareaField } from '@/shared/ui/form/FormField';
import { applyFieldErrors, hasErrorCode } from '@/shared/ui/form/formErrors';

import { DUE_DATE_MAX, DUE_DATE_MIN, TASK_ERROR_CODES, TASK_ESTIMATE_MAX, taskChanges, type Task } from '../../domain';
import { OptionSelect } from '../components/OptionSelect';
import { memberOptions, priorityOptions, typeOptions, UNASSIGNED } from '../components/options';
import { taskErrorMessage } from '../taskErrors';
import { tasksTexts } from '../texts';

import {
  emptyTaskForm,
  TASK_FORM_FIELDS,
  taskFormSchema,
  taskToForm,
  toTaskValues,
  type TaskFormInput,
  type TaskFormOutput,
} from './taskForm.schema';

const f = tasksTexts.fields;
const h = tasksTexts.hints;

interface TaskFormProps {
  readonly project: Project;
  // Sin tarea: alta. Con tarea: edición.
  readonly task?: Task;
  readonly label: string;
  readonly submitLabel: string;
  readonly submittingLabel: string;
  readonly cancelLabel: string;
  readonly onCancel: () => void;
  // Recibe los valores ya normalizados; lanza el error de la mutación para mostrarlo aquí.
  readonly onSubmit: (output: TaskFormOutput) => Promise<void>;
}

export function TaskForm({
  project,
  task,
  label,
  submitLabel,
  submittingLabel,
  cancelLabel,
  onCancel,
  onSubmit,
}: TaskFormProps) {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<TaskFormInput, unknown, TaskFormOutput>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: task ? taskToForm(task) : emptyTaskForm(),
  });
  const { errors, isSubmitting } = form.formState;
  const values = useWatch({ control: form.control });

  // En edición, sin cambios no hay nada que guardar.
  const parsed = taskFormSchema.safeParse(values);
  const unchanged = task !== undefined && parsed.success && taskChanges(toTaskValues(parsed.data), task) === null;

  const submit = form.handleSubmit(async (output) => {
    setFormError(null);
    try {
      await onSubmit(output);
    } catch (error) {
      if (hasErrorCode(error, TASK_ERROR_CODES.assigneeNotMember)) {
        form.setError(
          'assigneeId',
          { type: 'server', message: tasksTexts.errors.assigneeNotMember },
          { shouldFocus: true },
        );
      } else if (!applyFieldErrors(error, form.setError, TASK_FORM_FIELDS)) {
        setFormError(taskErrorMessage(error));
      }
    }
  });

  const assignees = [{ value: UNASSIGNED, label: tasksTexts.unassigned }, ...memberOptions(project, task?.assigneeId)];

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4" aria-label={label}>
      <FormField
        label={f.title}
        hint={h.title}
        autoComplete="off"
        error={errors.title?.message}
        {...form.register('title')}
      />
      <FormTextareaField
        label={f.description}
        hint={h.description}
        rows={6}
        error={errors.description?.message}
        {...form.register('description')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Controller
          control={form.control}
          name="priority"
          render={({ field }) => (
            <OptionSelect
              label={f.priority}
              value={field.value}
              options={priorityOptions}
              error={errors.priority?.message}
              onValueChange={field.onChange}
            />
          )}
        />
        <Controller
          control={form.control}
          name="type"
          render={({ field }) => (
            <OptionSelect
              label={f.type}
              value={field.value}
              options={typeOptions}
              error={errors.type?.message}
              onValueChange={field.onChange}
            />
          )}
        />
      </div>
      <Controller
        control={form.control}
        name="assigneeId"
        render={({ field }) => (
          <OptionSelect
            label={f.assignee}
            value={field.value}
            options={assignees}
            error={errors.assigneeId?.message}
            onValueChange={field.onChange}
          />
        )}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label={f.dueDate}
          hint={h.dueDate}
          type="date"
          min={DUE_DATE_MIN}
          max={DUE_DATE_MAX}
          error={errors.dueDate?.message}
          {...form.register('dueDate')}
        />
        <FormField
          label={f.estimate}
          hint={h.estimate}
          type="number"
          inputMode="numeric"
          min={0}
          max={TASK_ESTIMATE_MAX}
          step={1}
          error={errors.estimate?.message}
          {...form.register('estimate')}
        />
      </div>
      {formError ? (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button type="submit" disabled={isSubmitting || unchanged}>
          {isSubmitting ? submittingLabel : submitLabel}
        </Button>
      </div>
    </form>
  );
}
