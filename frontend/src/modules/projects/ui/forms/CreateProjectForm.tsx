// Alta de proyecto (plan-frontend F5, tarea 4).
//
// - `key` se convierte a mayúsculas mientras se escribe y se valida con `^[A-Z]{2,6}$`.
// - Un 409 `PROJECT_KEY_TAKEN` se muestra en el campo `key`; un 422 `QUOTA_EXCEEDED`, con un
//   mensaje específico (REQ-Z09); los `details` de un 400, en sus campos.
import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/shared/ui/button';
import { FormField, FormTextareaField } from '@/shared/ui/form/FormField';
import { applyFieldErrors, hasErrorCode } from '@/shared/ui/form/formErrors';

import { useCreateProject } from '../../application';
import { PROJECT_ERROR_CODES, type Project } from '../../domain';
import { projectErrorMessage } from '../projectErrors';
import { projectsTexts } from '../texts';

import { createProjectSchema, type CreateProjectValues } from './createProject.schema';

const texts = projectsTexts.create;

interface CreateProjectFormProps {
  readonly onCreated: (project: Project) => void;
  readonly onCancel: () => void;
}

export function CreateProjectForm({ onCreated, onCancel }: CreateProjectFormProps) {
  const create = useCreateProject();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CreateProjectValues>({
    resolver: zodResolver(createProjectSchema),
    defaultValues: { key: '', name: '', description: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const keyRegistration = form.register('key');

  const onKeyChange = (event: ChangeEvent<HTMLInputElement>) => {
    event.target.value = event.target.value.toUpperCase();
    return keyRegistration.onChange(event);
  };

  const onSubmit = form.handleSubmit(async ({ key, name, description }) => {
    setFormError(null);
    try {
      const project = await create.mutateAsync(description === '' ? { key, name } : { key, name, description });
      toast.success(texts.success);
      onCreated(project);
    } catch (error) {
      if (hasErrorCode(error, PROJECT_ERROR_CODES.projectKeyTaken)) {
        form.setError('key', { type: 'server', message: projectsTexts.errors.keyTaken }, { shouldFocus: true });
      } else if (!applyFieldErrors(error, form.setError, ['key', 'name', 'description'])) {
        setFormError(projectErrorMessage(error));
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
      <FormField
        label={projectsTexts.fields.key}
        hint={projectsTexts.hints.key}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        className="font-mono uppercase"
        error={errors.key?.message}
        {...keyRegistration}
        onChange={(event) => void onKeyChange(event)}
      />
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
      {formError ? (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          {texts.cancel}
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? texts.submitting : texts.submit}
        </Button>
      </div>
    </form>
  );
}
