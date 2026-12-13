// Cuenta (plan-frontend F4, tarea 7): datos, cambio de contraseña, cerrar todas las sesiones y baja.
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { PageHeader } from '@/shared/ui/PageHeader';

import { useSession } from '../../application';
import { RevokeAllSessions } from '../components/RevokeAllSessions';
import { ChangePasswordForm } from '../forms/ChangePasswordForm';
import { DeleteAccountForm } from '../forms/DeleteAccountForm';
import { authTexts } from '../texts';

const texts = authTexts.account;

export function AccountPage() {
  const { user } = useSession();

  return (
    <section className="max-w-2xl">
      <PageHeader title={texts.title} />
      <div className="flex flex-col gap-6">
        {user ? (
          <Card>
            <CardHeader>
              <CardTitle>{texts.profile}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">{authTexts.fields.name}</dt>
                <dd>{user.name}</dd>
                <dt className="text-muted-foreground">{authTexts.fields.email}</dt>
                <dd>{user.email}</dd>
              </dl>
            </CardContent>
          </Card>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>{texts.changePassword.title}</CardTitle>
            <CardDescription>{texts.changePassword.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{texts.revokeAll.title}</CardTitle>
            <CardDescription>{texts.revokeAll.description}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col">
            <RevokeAllSessions />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{texts.deleteAccount.title}</CardTitle>
            <CardDescription>{texts.deleteAccount.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <DeleteAccountForm />
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
