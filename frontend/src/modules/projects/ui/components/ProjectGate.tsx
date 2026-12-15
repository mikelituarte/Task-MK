// Carga del proyecto de la ruta para las páginas de detalle: esqueleto, «no encontrado» o error con
// reintento. Con el proyecto cargado, pinta `children`.
import type { ReactNode } from 'react';

import { ErrorState } from '@/shared/ui/ErrorState';
import { LoadingState } from '@/shared/ui/LoadingState';

import { useProject } from '../../application';
import type { Project } from '../../domain';
import { isNotFound } from '../projectErrors';

import { ProjectNotFound } from './ProjectNotFound';

interface ProjectGateProps {
  readonly projectId: string;
  readonly children: (project: Project) => ReactNode;
}

export function ProjectGate({ projectId, children }: ProjectGateProps) {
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
