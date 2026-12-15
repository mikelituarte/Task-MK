// Cerrar todas las sesiones, incluida la actual (plan-frontend F4, tarea 7; D-20). Tras el éxito,
// flujo de logout.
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
  AlertDialogTrigger,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';

import { useRevokeAllSessions } from '../../application';
import { errorMessage } from '@/shared/ui/form/formErrors';
import { authTexts } from '../texts';

const texts = authTexts.account.revokeAll;

export function RevokeAllSessions() {
  const revokeAll = useRevokeAllSessions();

  const confirm = () => {
    revokeAll.mutate(undefined, { onError: (error) => toast.error(errorMessage(error)) });
  };

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" className="self-start" disabled={revokeAll.isPending}>
          {texts.submit}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{texts.confirmTitle}</AlertDialogTitle>
          <AlertDialogDescription>{texts.confirmDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{authTexts.account.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={confirm}>{texts.confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
