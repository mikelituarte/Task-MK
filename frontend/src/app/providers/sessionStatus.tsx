// Estado de la sesión para los guards del router (plan-frontend F3, tarea 3; F4, tarea 3).
//
// Sale de `useSession` del módulo auth (`GET /auth/me` con `hasSession`). Los guards no conocen el
// módulo: solo este provider usa su API pública.
import { createContext, useContext, type ReactNode } from 'react';

import { useSession, type SessionStatus } from '@/modules/auth';

export type { SessionStatus };

const SessionStatusContext = createContext<SessionStatus | null>(null);

interface SessionStatusProviderProps {
  children: ReactNode;
  // Sustituye el estado calculado (tests de rutas sin módulo auth).
  status?: SessionStatus;
}

function AuthSessionStatus({ children }: { children: ReactNode }) {
  const { status } = useSession();
  return <SessionStatusContext.Provider value={status}>{children}</SessionStatusContext.Provider>;
}

export function SessionStatusProvider({ children, status }: SessionStatusProviderProps) {
  if (status !== undefined) {
    return <SessionStatusContext.Provider value={status}>{children}</SessionStatusContext.Provider>;
  }
  return <AuthSessionStatus>{children}</AuthSessionStatus>;
}

export function useSessionStatus(): SessionStatus {
  const status = useContext(SessionStatusContext);
  if (status === null) {
    throw new Error('useSessionStatus necesita SessionStatusProvider');
  }
  return status;
}
