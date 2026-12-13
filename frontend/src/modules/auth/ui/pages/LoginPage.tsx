// Login (plan-frontend F4, tarea 4). Sin enlace a `/register`: el alta solo llega por invitación
// (SEC-003). Tras el éxito, el guard de rutas públicas lleva a la aplicación.
import { PageHeader } from '@/shared/ui/PageHeader';

import { LoginForm } from '../forms/LoginForm';
import { authTexts } from '../texts';

export function LoginPage() {
  return (
    <section>
      <PageHeader title={authTexts.login.title} />
      <div className="flex flex-col gap-6">
        <LoginForm />
        <p className="text-sm text-muted-foreground">{authTexts.login.forgotPassword}</p>
      </div>
    </section>
  );
}
