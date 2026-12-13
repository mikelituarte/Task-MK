// Guard de las rutas públicas (plan-frontend F3, tarea 3): con sesión, redirige a `/projects`.
import { Navigate, Outlet } from 'react-router-dom';

import { useSessionStatus } from '@/app/providers/sessionStatus';
import { LoadingState } from '@/shared/ui/LoadingState';

export function PublicOnlyRoute() {
  const status = useSessionStatus();

  if (status === 'loading') {
    return (
      <div className="mx-auto max-w-md p-8">
        <LoadingState />
      </div>
    );
  }
  if (status === 'authenticated') {
    return <Navigate to="/projects" replace />;
  }
  return <Outlet />;
}
