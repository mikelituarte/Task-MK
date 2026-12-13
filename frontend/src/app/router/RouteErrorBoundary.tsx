// Error de una ruta (plan-frontend F3, tarea 6): 404, fallo al cargar un chunk o error inesperado.
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';

import { ErrorState } from '@/shared/ui/ErrorState';

import { ChunkErrorView } from './ChunkErrorView';
import { isChunkLoadError } from './chunkError';
import { NotFoundPage } from './NotFoundPage';

interface RouteErrorBoundaryProps {
  onReload?: () => void;
}

export function RouteErrorBoundary({ onReload = () => window.location.reload() }: RouteErrorBoundaryProps) {
  const error = useRouteError();

  if (isRouteErrorResponse(error) && error.status === 404) {
    return <NotFoundPage />;
  }
  if (isChunkLoadError(error)) {
    return <ChunkErrorView onReload={onReload} />;
  }
  return (
    <div className="mx-auto max-w-md py-16">
      <ErrorState error={error} />
    </div>
  );
}
