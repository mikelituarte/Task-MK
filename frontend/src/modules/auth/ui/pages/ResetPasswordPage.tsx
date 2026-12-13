// Página provisional (plan-frontend F3, tarea 3): la sustituye la fase del módulo.
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';

import { authTexts } from '../texts';

export function ResetPasswordPage() {
  return (
    <section>
      <PageHeader title={authTexts.resetPassword.title} />
      <EmptyState title={authTexts.provisional} />
    </section>
  );
}
