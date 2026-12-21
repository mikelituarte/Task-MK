// Aviso de proyecto archivado en las pantallas de tareas: solo lectura (tabla de archivados de
// plan-frontend §7.3). Propio de `tasks` por la misma razón que `TaskProjectGate`.
import { ArchiveIcon } from 'lucide-react';

import { tasksTexts } from '../texts';

export function ArchivedProjectNotice({ owner }: { readonly owner: boolean }) {
  const texts = tasksTexts.archivedNotice;
  return (
    <div role="note" className="mb-6 flex items-start gap-3 rounded-lg border bg-muted/50 p-4 text-sm">
      <ArchiveIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="flex flex-col gap-1">
        <p className="font-medium">{texts.title}</p>
        <p className="text-muted-foreground">{owner ? texts.ownerDescription : texts.description}</p>
      </div>
    </div>
  );
}
