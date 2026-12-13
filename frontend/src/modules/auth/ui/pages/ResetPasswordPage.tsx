// Recuperación de contraseña (plan-frontend F4, tarea 5; D-21, D-38). No crea sesión: tras el éxito
// lleva a `/login`.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { PageHeader } from '@/shared/ui/PageHeader';

import { InvalidLink } from '../components/InvalidLink';
import { ResetPasswordForm } from '../forms/ResetPasswordForm';
import { authTexts } from '../texts';
import { useFragmentToken } from '../useFragmentToken';

export function ResetPasswordPage() {
  const token = useFragmentToken();
  const navigate = useNavigate();
  const [invalid, setInvalid] = useState(false);

  return (
    <section>
      <PageHeader title={authTexts.resetPassword.title} description={authTexts.resetPassword.description} />
      {token === null || invalid ? (
        <InvalidLink />
      ) : (
        <ResetPasswordForm
          token={token}
          onInvalidLink={() => setInvalid(true)}
          onDone={() => void navigate('/login', { replace: true })}
        />
      )}
    </section>
  );
}
