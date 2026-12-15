// Baja de cuenta (plan-frontend F4, tarea 7). Pide la contraseña actual y una confirmación en un
// diálogo; tras el éxito, flujo de logout. Contrato pendiente de contrastar en H8 (BE-F8).
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';

import { AUTH_ERROR_CODES } from '../../domain';
import { useDeleteAccount } from '../../application';
import { FormField } from '@/shared/ui/form/FormField';
import { applyFieldErrors, errorMessage, hasErrorCode } from '@/shared/ui/form/formErrors';
import { authTexts } from '../texts';

import { deleteAccountSchema, type DeleteAccountValues } from './deleteAccount.schema';

const texts = authTexts.account.deleteAccount;

export function DeleteAccountForm() {
  const deleteAccount = useDeleteAccount();
  const [pending, setPending] = useState<DeleteAccountValues | null>(null);
  const form = useForm<DeleteAccountValues>({
    resolver: zodResolver(deleteAccountSchema),
    defaultValues: { currentPassword: '' },
  });
  const { errors } = form.formState;

  // El formulario valida y abre el diálogo; la petición solo sale al confirmar.
  const onSubmit = form.handleSubmit((values) => setPending(values));

  const confirm = async () => {
    const values = pending;
    setPending(null);
    if (values === null) {
      return;
    }
    try {
      await deleteAccount.mutateAsync(values.currentPassword);
    } catch (error) {
      if (hasErrorCode(error, AUTH_ERROR_CODES.invalidCurrentPassword)) {
        form.setError(
          'currentPassword',
          { type: 'server', message: authTexts.errors.invalidCurrentPassword },
          { shouldFocus: true },
        );
      } else if (hasErrorCode(error, AUTH_ERROR_CODES.lastOwner)) {
        toast.error(authTexts.errors.lastOwner);
      } else if (!applyFieldErrors(error, form.setError, ['currentPassword'])) {
        toast.error(errorMessage(error));
      }
    }
  };

  return (
    <>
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
        <Button type="submit" variant="destructive" className="self-start" disabled={deleteAccount.isPending}>
          {texts.submit}
        </Button>
      </form>
      <AlertDialog open={pending !== null} onOpenChange={(open) => (open ? undefined : setPending(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{texts.confirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{texts.confirmDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{authTexts.account.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirm()}>
              {texts.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
