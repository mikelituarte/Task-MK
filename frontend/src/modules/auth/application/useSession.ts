// Estado de la sesión (plan-frontend F4, tarea 3): `GET /auth/me` con la clave `['auth','me']`.
//
// Solo se pide con `hasSession`: una visita anónima no llama a `/auth/me` ni a `/auth/refresh`
// (matriz de F2, SEC-044). Con `hasSession`, un 401 de `/auth/me` ya pasa por un refresh en el
// cliente HTTP; si sigue siendo 401 es definitivo y la sesión termina. 429, 5xx y errores de red son
// temporales (D-22): no terminan la sesión.
import { useQuery } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';

import { isAppError } from '@/shared/domain';

import type { User } from '../domain';

import { useAuthDependencies } from './AuthContext';
import { authKeys } from './authKeys';

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

// Cinco minutos: se vuelve a comprobar al recuperar el foco, sin repetir la petición en cada montaje.
const SESSION_STALE_TIME_MS = 5 * 60 * 1000;

export interface SessionView {
  readonly status: SessionStatus;
  // Usuario confirmado por el servidor. Puede faltar con sesión si `/auth/me` falla de forma temporal.
  readonly user: User | undefined;
}

export function useHasSession(): boolean {
  const { session } = useAuthDependencies();
  return useSyncExternalStore(session.subscribe, session.hasSession);
}

function isDefinitive401(error: unknown): boolean {
  return isAppError(error) && error.kind === 'unauthorized';
}

export function useSession(): SessionView {
  const { repository, session } = useAuthDependencies();
  const hasSession = useHasSession();
  const query = useQuery({
    queryKey: authKeys.me(),
    queryFn: () => repository.getCurrentUser(),
    enabled: hasSession,
    staleTime: SESSION_STALE_TIME_MS,
  });

  const ended = isDefinitive401(query.error);
  useEffect(() => {
    if (ended && session.hasSession()) {
      session.end();
    }
  }, [ended, session]);

  if (!hasSession || ended) {
    return { status: 'anonymous', user: undefined };
  }
  if (query.data !== undefined) {
    return { status: 'authenticated', user: query.data };
  }
  // Error temporal tras los reintentos: la sesión sigue (D-22) y cada pantalla muestra su error.
  return { status: query.isError ? 'authenticated' : 'loading', user: undefined };
}
