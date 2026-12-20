// Edición de `name` y `description` (plan-frontend F5, tarea 4). Solo envía los campos que cambian;
// sin cambios no hay petición (REQ-Z03; `{}` da 400). En un proyecto archivado, solo lectura.
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/shared/ui/button';
import { FormField, FormTextareaField } from '@/shared/ui/form/FormField';
import { applyFieldErrors } from '@/shared/ui/form/formErrors';

import { useUpdateProject } from '../../application';
import type { Project } from '../../domain';
import { projectErrorMessage } from '../projectErrors';
import { projectsTexts } from '../texts';

import { editDefaults, editProjectSchema, projectChanges, type EditProjectValues } from './editProject.schema';

const texts = projectsTexts.settings.edit;

interface EditProjectFormProps {
  readonly project: Project;
  readonly readOnly: boolean;
}

export function EditProjectForm({ project, readOnly }: EditProjectFormProps) {
  const update = useUpdateProject(project.id);
  const form = useForm<EditProjectValues>({
    resolver: zodResolver(editProjectSchema),
    defaultValues: editDefaults(project),
  });
  const { errors, isSubmitting } = form.formState;
  const values = useWatch({ control: form.control });

  // El proyecto guardado (o recargado) es la nueva referencia del formulario.
  useEffect(() => {
    form.reset(editDefaults(project));
  }, [form, project]);

  const parsed = editProjectSchema.safeParse(values);
  const unchanged = parsed.success && projectChanges(parsed.data, project) === null;

  const onSubmit = form.handleSubmit(async (submitted) => {
    const changes = projectChanges(submitted, project);
    if (changes === null) {
      return;
    }
    try {
      await update.mutateAsync(changes);
      toast.success(texts.success);
    } catch (error) {
      if (!applyFieldErrors(error, form.setError, ['name', 'description'])) {
        toast.error(projectErrorMessage(error));
      }
    }
  });

  return (
    <form
      noValidate
      onSubmit={(event) => void onSubmit(event)}
      className="flex flex-col gap-4"
      aria-label={texts.title}
    >
      <fieldset disabled={readOnly} className="flex flex-col gap-4">
        <FormField label={projectsTexts.fields.key} value={project.key} readOnly disabled className="font-mono" />
        <FormField
          label={projectsTexts.fields.name}
          autoComplete="off"
          error={errors.name?.message}
          {...form.register('name')}
        />
        <FormTextareaField
          label={projectsTexts.fields.description}
          hint={projectsTexts.hints.description}
          rows={4}
          error={errors.description?.message}
          {...form.register('description')}
        />
      </fieldset>
      {readOnly ? null : (
        <Button type="submit" className="self-start" disabled={isSubmitting || unchanged}>
          {isSubmitting ? texts.submitting : texts.submit}
        </Button>
      )}
    </form>
  );
}
