// Estado de la sesión para los guards del router (plan-frontend F3, tarea 3).
//
// Provisional hasta FE-F4: sale del indicador `hasSession` de F2. En FE-F4, `useSession` del
// módulo auth (`GET /auth/me`) aporta el estado `loading` y la confirmación del servidor.
import { createContext, useContext, type ReactNode } from 'react';

import { useSessionStore } from '@/shared/infrastructure/http';

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

const SessionStatusContext = createContext<SessionStatus | null>(null);

interface SessionStatusProviderProps {
  children: ReactNode;
  // Sustituye el estado calculado (tests y, en FE-F4, el resultado de `useSession`).
  status?: SessionStatus;
}

export function SessionStatusProvider({ children, status }: SessionStatusProviderProps) {
  const hasSession = useSessionStore((state) => state.hasSession);
  const value = status ?? (hasSession ? 'authenticated' : 'anonymous');
  return <SessionStatusContext.Provider value={value}>{children}</SessionStatusContext.Provider>;
}

export function useSessionStatus(): SessionStatus {
  const status = useContext(SessionStatusContext);
  if (status === null) {
    throw new Error('useSessionStatus necesita SessionStatusProvider');
  }
  return status;
}
