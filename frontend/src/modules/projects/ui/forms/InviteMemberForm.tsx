// Invitar a un proyecto (plan-frontend F6, tarea 2; SEC-014). Solo `owner` y solo si no está
// archivado: la página no lo pinta en otro caso.
//
// - Tras el 202 se muestra siempre el mismo mensaje neutro y el formulario vuelve a su estado
//   inicial, exista o no la cuenta y aunque ya sea miembro. No se consulta ni se deduce nada del email.
// - El email invitado solo vive en el estado del formulario: no se guarda ni se registra.
// - Un 400 con `details` va a su campo. Un 429 (con `Retry-After`) o un 422 `QUOTA_EXCEEDED` se
//   muestran en el formulario; un 403, un 404 o un 422 `PROJECT_ARCHIVED`, en un toast, porque la
//   página cambia al recargar el proyecto.
import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { isAppError } from '@/shared/domain';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form/FormField';
import { applyFieldErrors } from '@/shared/ui/form/formErrors';
import { Label } from '@/shared/ui/label';

import { useInviteMember } from '../../application';
import { PROJECT_ERROR_CODES } from '../../domain';
import { RoleSelect } from '../components/RoleSelect';
import { membershipErrorMessage } from '../projectErrors';
import { projectsTexts } from '../texts';

import {
  INVITE_DEFAULTS,
  inviteMemberSchema,
  type InviteMemberFormInput,
  type InviteMemberValues,
} from './inviteMember.schema';

const texts = projectsTexts.invite;

// Errores tras los que el proyecto se recarga y el formulario puede desaparecer.
function changesPage(error: unknown): boolean {
  return (
    isAppError(error) &&
    (error.kind === 'forbidden' || error.kind === 'notFound' || error.code === PROJECT_ERROR_CODES.projectArchived)
  );
}

export function InviteMemberForm({ projectId }: { readonly projectId: string }) {
  const invite = useInviteMember(projectId);
  const roleId = useId();
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<InviteMemberFormInput, unknown, InviteMemberValues>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: INVITE_DEFAULTS,
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ email, role }) => {
    setSent(false);
    setFormError(null);
    try {
      await invite.mutateAsync({ email, role });
      form.reset(INVITE_DEFAULTS);
      setSent(true);
    } catch (error) {
      if (applyFieldErrors(error, form.setError, ['email', 'role'])) {
        return;
      }
      if (changesPage(error)) {
        toast.error(membershipErrorMessage(error));
      } else {
        setFormError(membershipErrorMessage(error));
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
      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <FormField
          label={texts.email}
          type="email"
          autoComplete="off"
          error={errors.email?.message}
          {...form.register('email')}
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor={roleId}>{texts.role}</Label>
          <Controller
            control={form.control}
            name="role"
            render={({ field }) => (
              <RoleSelect
                id={roleId}
                value={field.value}
                onValueChange={field.onChange}
                aria-invalid={errors.role ? true : undefined}
              />
            )}
          />
          {errors.role?.message ? <p className="text-sm text-destructive">{errors.role.message}</p> : null}
        </div>
      </div>
      {formError ? (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      ) : null}
      <p role="status" className="text-sm text-muted-foreground">
        {sent ? texts.sent : null}
      </p>
      <Button type="submit" className="self-start" disabled={isSubmitting}>
        {isSubmitting ? texts.submitting : texts.submit}
      </Button>
    </form>
  );
}
