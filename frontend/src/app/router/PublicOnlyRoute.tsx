// Guard de las rutas públicas (plan-frontend F3, tarea 3): con sesión, redirige con `replace` al
// destino que recordó ProtectedRoute o a `/projects`. La redirección quita también el fragmento de
// un enlace con token (F4, tarea 5).
import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { HOME_PATH } from '@/app/paths';
import { useSessionStatus } from '@/app/providers/sessionStatus';
import { LoadingState } from '@/shared/ui/LoadingState';

// Solo rutas internas: ni `//host` ni `/\host`, que el navegador trataría como otro origen.
function internalPath(state: unknown): string | undefined {
  if (typeof state !== 'object' || state === null || !('from' in state)) {
    return undefined;
  }
  const { from } = state;
  return typeof from === 'string' && /^\/(?![/\\])/u.test(from) ? from : undefined;
}

export function PublicOnlyRoute() {
  const status = useSessionStatus();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="mx-auto max-w-md p-8">
        <LoadingState />
      </div>
    );
  }
  if (status === 'authenticated') {
    return <Navigate to={internalPath(location.state) ?? HOME_PATH} replace />;
  }
  return <Outlet />;
}
