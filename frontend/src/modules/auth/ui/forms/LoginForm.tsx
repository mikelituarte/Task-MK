// Formulario de login (plan-frontend F4, tareas 4 y 8). Cualquier fallo de credenciales muestra el
// mismo mensaje genérico; un 429 muestra la espera (D-40). Un 401 aquí no dispara refresh (SEC-044).
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { isAppError } from '@/shared/domain';
import { Button } from '@/shared/ui/button';

import { useLogin } from '../../application';
import { FormField } from '@/shared/ui/form/FormField';
import { errorMessage } from '@/shared/ui/form/formErrors';
import { authTexts } from '../texts';

import { loginSchema, type LoginValues } from './login.schema';

function loginErrorMessage(error: unknown): string {
  // 400 y 401: mensaje genérico, sin pistas sobre qué ha fallado.
  if (isAppError(error) && (error.kind === 'unauthorized' || error.kind === 'validation')) {
    return authTexts.login.invalidCredentials;
  }
  return errorMessage(error);
}

export function LoginForm() {
  const login = useLogin();
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await login.mutateAsync(values);
    } catch (error) {
      form.resetField('password');
      toast.error(loginErrorMessage(error));
    }
  });

  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
      <FormField
        label={authTexts.fields.email}
        type="email"
        autoComplete="username"
        error={errors.email?.message}
        {...form.register('email')}
      />
      <FormField
        label={authTexts.fields.password}
        type="password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...form.register('password')}
      />
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? authTexts.login.submitting : authTexts.login.submit}
      </Button>
    </form>
  );
}
