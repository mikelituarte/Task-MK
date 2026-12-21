// Carga del proyecto de la ruta para las pantallas de tareas: esqueleto, «no encontrado» sin indicar
// el motivo (SEC-015) o error con reintento. Con el proyecto cargado, pinta `children`.
//
// Es propio de `tasks` y no el `ProjectGate` de `projects`: un componente exportado por
// `projects/index.ts` acabaría en el chunk principal, porque el arranque importa ese fichero (D-35).
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { useProject, type Project } from '@/modules/projects';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { ErrorState } from '@/shared/ui/ErrorState';
import { LoadingState } from '@/shared/ui/LoadingState';
import { PageHeader } from '@/shared/ui/PageHeader';

import { isNotFound } from '../taskErrors';
import { tasksTexts } from '../texts';

interface TaskProjectGateProps {
  readonly projectId: string;
  readonly children: (project: Project) => ReactNode;
}

export function TaskProjectGate({ projectId, children }: TaskProjectGateProps) {
  const query = useProject(projectId);

  // Un 404 manda aunque haya datos anteriores en caché: el proyecto ya no existe o he perdido el
  // acceso (p. ej. tras invalidarlo por un error de una mutación).
  if (query.isError && isNotFound(query.error)) {
    return <ProjectNotFound />;
  }
  if (query.data !== undefined) {
    return children(query.data);
  }
  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  return <LoadingState />;
}

function ProjectNotFound() {
  const texts = tasksTexts.projectNotFound;
  return (
    <section>
      <PageHeader title={texts.title} />
      <EmptyState
        title={texts.description}
        action={
          <Button asChild variant="outline">
            <Link to="/projects">{texts.back}</Link>
          </Button>
        }
      />
    </section>
  );
}
