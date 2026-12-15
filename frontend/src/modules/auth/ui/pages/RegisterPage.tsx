// Alta por invitación (plan-frontend F4, tarea 5; D-01, D-38). Tras el éxito hay sesión y el guard
// de rutas públicas lleva a la aplicación.
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Button } from '@/shared/ui/button';
import { ErrorState } from '@/shared/ui/ErrorState';
import { LoadingState } from '@/shared/ui/LoadingState';
import { PageHeader } from '@/shared/ui/PageHeader';

import { AUTH_ERROR_CODES } from '../../domain';
import { useRegisterPreview } from '../../application';
import { InvalidLink } from '../components/InvalidLink';
import { hasErrorCode } from '@/shared/ui/form/formErrors';
import { RegisterForm } from '../forms/RegisterForm';
import { authTexts } from '../texts';
import { useFragmentToken } from '../useFragmentToken';

type Outcome = 'form' | 'invalidLink' | 'alreadyRegistered';

function isInvalidLinkError(error: unknown): boolean {
  // 422 `ACCOUNT_TOKEN_INVALID`, o un token que ni siquiera tiene un formato aceptable (400).
  return hasErrorCode(error, AUTH_ERROR_CODES.accountTokenInvalid) || hasErrorCode(error, 'VALIDATION_ERROR');
}

function RegisterContent({ token }: { readonly token: string }) {
  const preview = useRegisterPreview(token);
  const [outcome, setOutcome] = useState<Outcome>('form');

  if (outcome === 'invalidLink' || isInvalidLinkError(preview.error)) {
    return <InvalidLink />;
  }
  if (outcome === 'alreadyRegistered') {
    return (
      <div role="alert" className="flex flex-col gap-4 rounded-lg border p-6">
        <p className="text-sm">{authTexts.register.alreadyRegistered}</p>
        <Button asChild>
          <Link to="/login">{authTexts.register.goToLogin}</Link>
        </Button>
      </div>
    );
  }
  if (preview.isError) {
    return <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />;
  }
  if (preview.data === undefined) {
    return <LoadingState />;
  }
  return (
    <RegisterForm
      token={token}
      email={preview.data}
      onInvalidLink={() => setOutcome('invalidLink')}
      onAlreadyRegistered={() => setOutcome('alreadyRegistered')}
    />
  );
}

export function RegisterPage() {
  const token = useFragmentToken();
  return (
    <section>
      <PageHeader title={authTexts.register.title} description={authTexts.register.description} />
      {token === null ? <InvalidLink /> : <RegisterContent token={token} />}
    </section>
  );
}
