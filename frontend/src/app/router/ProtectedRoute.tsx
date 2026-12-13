// Guard de las rutas protegidas (plan-frontend F3, tarea 3): muestra un loader mientras se
// resuelve la sesión y, sin sesión, redirige a `/login` recordando a dónde se quería ir.
import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { useSessionStatus } from '@/app/providers/sessionStatus';
import { LoadingState } from '@/shared/ui/LoadingState';

export function ProtectedRoute() {
  const status = useSessionStatus();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="mx-auto max-w-md p-8">
        <LoadingState />
      </div>
    );
  }
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}
