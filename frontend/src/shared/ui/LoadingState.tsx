// Esqueletos de carga genéricos (plan-frontend F3, tarea 7).
import { Skeleton } from '@/shared/ui/skeleton';
import { sharedTexts } from '@/shared/ui/texts';

interface LoadingStateProps {
  // Número de filas del esqueleto.
  rows?: number;
}

export function LoadingState({ rows = 3 }: LoadingStateProps) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      <span className="sr-only">{sharedTexts.states.loading}</span>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-10 w-full" />
      ))}
    </div>
  );
}
