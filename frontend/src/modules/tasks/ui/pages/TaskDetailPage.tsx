// Página provisional (plan-frontend F3, tarea 3): la sustituye F7. Panel lateral (`Sheet`) sobre la
// lista de tareas; al cerrarlo vuelve a la lista.
import { useNavigate } from 'react-router-dom';

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';

import { tasksTexts } from '../texts';

export function TaskDetailPage() {
  const navigate = useNavigate();

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) {
          void navigate('..');
        }
      }}
    >
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{tasksTexts.detail.title}</SheetTitle>
          <SheetDescription>{tasksTexts.provisional}</SheetDescription>
        </SheetHeader>
      </SheetContent>
    </Sheet>
  );
}
