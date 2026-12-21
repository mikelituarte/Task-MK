// Panel lateral (`Sheet`) de una tarea en la ruta anidada `/projects/:projectId/tasks/:taskId`
// (plan-frontend F7, tarea 5). Se pinta dentro de `TasksPage`, que le pasa el proyecto ya cargado.
// Al cerrarse vuelve a la lista conservando los filtros (`search` de la URL).
import { useCallback } from 'react';
import { useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';

import type { Project } from '@/modules/projects';
import { Sheet, SheetContent } from '@/shared/ui/sheet';

import { TaskPanel } from '../components/TaskPanel';

export function TaskDetailPage() {
  const project = useOutletContext<Project>();
  const taskId = useParams()['taskId'] ?? '';
  const navigate = useNavigate();
  const { search } = useLocation();

  // Asíncrono en el data router: quien lo llama espera antes de tocar la caché.
  const close = useCallback(
    () => navigate({ pathname: `/projects/${project.id}/tasks`, search }),
    [navigate, project.id, search],
  );

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) {
          void close();
        }
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <TaskPanel project={project} taskId={taskId} onClose={close} />
      </SheetContent>
    </Sheet>
  );
}
