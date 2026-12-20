// Cambio de contraseña (plan-frontend F4, tarea 7). La sesión actual continúa (REQ-A05).
// Un 422 `INVALID_CURRENT_PASSWORD` se muestra en el campo de la contraseña actual (D-15).
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/shared/ui/button';

import { AUTH_ERROR_CODES } from '../../domain';
import { useChangePassword } from '../../application';
import { FormField } from '@/shared/ui/form/FormField';
import { applyFieldErrors, errorMessage, hasErrorCode } from '@/shared/ui/form/formErrors';
import { authTexts } from '../texts';

import { changePasswordSchema, type ChangePasswordValues } from './changePassword.schema';

const texts = authTexts.account.changePassword;

export function ChangePasswordForm() {
  const change = useChangePassword();
  const form = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await change.mutateAsync(values);
      form.reset();
      toast.success(texts.success);
    } catch (error) {
      if (hasErrorCode(error, AUTH_ERROR_CODES.invalidCurrentPassword)) {
        form.setError(
          'currentPassword',
          { type: 'server', message: authTexts.errors.invalidCurrentPassword },
          { shouldFocus: true },
        );
      } else if (!applyFieldErrors(error, form.setError, ['currentPassword', 'newPassword'])) {
        toast.error(errorMessage(error));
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
        label={authTexts.fields.currentPassword}
        type="password"
        autoComplete="current-password"
        error={errors.currentPassword?.message}
        {...form.register('currentPassword')}
      />
      <FormField
        label={authTexts.fields.newPassword}
        type="password"
        autoComplete="new-password"
        hint={authTexts.passwordHint}
        error={errors.newPassword?.message}
        {...form.register('newPassword')}
      />
      <Button type="submit" className="self-start" disabled={isSubmitting}>
        {isSubmitting ? texts.submitting : texts.submit}
      </Button>
    </form>
  );
}
