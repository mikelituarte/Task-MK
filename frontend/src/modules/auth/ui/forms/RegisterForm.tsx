// Formulario de alta (plan-frontend F4, tareas 5 y 8). El email de la invitación se muestra de solo
// lectura y no se envía: el backend lo saca del token, que va en el cuerpo.
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/shared/ui/button';

import { AUTH_ERROR_CODES } from '../../domain';
import { useRegister } from '../../application';
import { FormField } from '@/shared/ui/form/FormField';
import { applyFieldErrors, errorMessage, hasErrorCode } from '@/shared/ui/form/formErrors';
import { authTexts } from '../texts';

import { registerSchema, type RegisterValues } from './register.schema';

interface RegisterFormProps {
  readonly token: string;
  readonly email: string;
  readonly onInvalidLink: () => void;
  readonly onAlreadyRegistered: () => void;
}

export function RegisterForm({ token, email, onInvalidLink, onAlreadyRegistered }: RegisterFormProps) {
  const register = useRegister();
  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await register.mutateAsync({ token, name: values.name, password: values.password });
      toast.success(authTexts.register.success);
    } catch (error) {
      if (hasErrorCode(error, AUTH_ERROR_CODES.accountTokenInvalid)) {
        onInvalidLink();
      } else if (hasErrorCode(error, AUTH_ERROR_CODES.emailAlreadyRegistered)) {
        onAlreadyRegistered();
      } else if (!applyFieldErrors(error, form.setError, ['name', 'password'])) {
        toast.error(errorMessage(error));
      }
    }
  });

  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
      <FormField label={authTexts.fields.email} type="email" value={email} readOnly autoComplete="username" />
      <FormField
        label={authTexts.fields.name}
        autoComplete="name"
        error={errors.name?.message}
        {...form.register('name')}
      />
      <FormField
        label={authTexts.fields.password}
        type="password"
        autoComplete="new-password"
        hint={authTexts.passwordHint}
        error={errors.password?.message}
        {...form.register('password')}
      />
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? authTexts.register.submitting : authTexts.register.submit}
      </Button>
    </form>
  );
}
