// Estado vacío genérico (plan-frontend F3, tarea 7).
import type { ReactNode } from 'react';

import { sharedTexts } from '@/shared/ui/texts';

interface EmptyStateProps {
  title?: string;
  description?: string;
  // Acción opcional (p. ej. un botón para crear el primer elemento).
  action?: ReactNode;
}

export function EmptyState({ title = sharedTexts.states.emptyTitle, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center">
      <p className="font-medium">{title}</p>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
