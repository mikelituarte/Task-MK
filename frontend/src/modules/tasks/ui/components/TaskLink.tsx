// Enlace al panel de una tarea. Conserva los filtros (`search` de la URL) para volver a la misma vista
// al cerrar el panel. El título es texto: nunca HTML ni enlace automático (REQ-C07).
import { Link, useLocation } from 'react-router-dom';

import type { Task } from '../../domain';

export function TaskLink({ task }: { readonly task: Task }) {
  const { search } = useLocation();
  return (
    <Link
      to={{ pathname: `/projects/${task.projectId}/tasks/${task.id}`, search }}
      className="font-medium break-words underline-offset-4 hover:underline"
    >
      {task.title}
    </Link>
  );
}
