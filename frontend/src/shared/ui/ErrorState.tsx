// Estado de error genérico (plan-frontend F3, tarea 7). Muestra el mensaje de un `AppError` y su
// `requestId`, si existe, para que la persona usuaria pueda citarlo. Nunca muestra trazas ni el
// mensaje de un error que no sea `AppError` (podría contener detalles internos).
import { isAppError } from '@/shared/domain';
import { Button } from '@/shared/ui/button';
import { sharedTexts } from '@/shared/ui/texts';

interface ErrorStateProps {
  error: unknown;
  title?: string;
  onRetry?: () => void;
}

export function ErrorState({ error, title = sharedTexts.states.errorTitle, onRetry }: ErrorStateProps) {
  const message = isAppError(error) ? error.message : sharedTexts.states.unexpectedError;
  const requestId = isAppError(error) ? error.requestId : undefined;

  return (
    <div role="alert" className="flex flex-col items-center gap-2 rounded-lg border p-8 text-center">
      <p className="font-medium">{title}</p>
      <p className="text-sm text-muted-foreground">{message}</p>
      {requestId ? (
        <p className="text-xs text-muted-foreground">
          {sharedTexts.states.requestId}: <code className="font-mono select-all">{requestId}</code>
        </p>
      ) : null}
      {onRetry ? (
        <Button variant="outline" className="mt-2" onClick={onRetry}>
          {sharedTexts.states.retry}
        </Button>
      ) : null}
    </div>
  );
}
