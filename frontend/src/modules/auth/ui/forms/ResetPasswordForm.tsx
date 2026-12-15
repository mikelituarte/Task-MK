// Formulario de recuperación (plan-frontend F4, tareas 5 y 8). No crea sesión (D-21).
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/shared/ui/button';

import { AUTH_ERROR_CODES } from '../../domain';
import { useResetPassword } from '../../application';
import { FormField } from '@/shared/ui/form/FormField';
import { applyFieldErrors, errorMessage, hasErrorCode } from '@/shared/ui/form/formErrors';
import { authTexts } from '../texts';

import { resetPasswordSchema, type ResetPasswordValues } from './resetPassword.schema';

interface ResetPasswordFormProps {
  readonly token: string;
  readonly onInvalidLink: () => void;
  readonly onDone: () => void;
}

export function ResetPasswordForm({ token, onInvalidLink, onDone }: ResetPasswordFormProps) {
  const reset = useResetPassword();
  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await reset.mutateAsync({ token, password: values.password });
      toast.success(authTexts.resetPassword.success);
      onDone();
    } catch (error) {
      if (hasErrorCode(error, AUTH_ERROR_CODES.accountTokenInvalid)) {
        onInvalidLink();
      } else if (!applyFieldErrors(error, form.setError, ['password'])) {
        toast.error(errorMessage(error));
      }
    }
  });

  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
      <FormField
        label={authTexts.fields.newPassword}
        type="password"
        autoComplete="new-password"
        hint={authTexts.passwordHint}
        error={errors.password?.message}
        {...form.register('password')}
      />
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? authTexts.resetPassword.submitting : authTexts.resetPassword.submit}
      </Button>
    </form>
  );
}
