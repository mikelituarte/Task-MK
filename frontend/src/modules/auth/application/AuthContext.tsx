// Inyección de dependencias del módulo auth (plan-frontend §3.1): un Context entrega el
// repositorio y el estado de sesión, sustituibles en tests sin mocks de módulos.
import { createContext, useContext, type ReactNode } from 'react';

import type { AuthRepository, SessionState } from '../domain';

export interface AuthDependencies {
  readonly repository: AuthRepository;
  readonly session: SessionState;
}

const AuthContext = createContext<AuthDependencies | null>(null);

interface AuthProviderProps {
  readonly value: AuthDependencies;
  readonly children: ReactNode;
}

export function AuthProvider({ value, children }: AuthProviderProps) {
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthDependencies(): AuthDependencies {
  const value = useContext(AuthContext);
  if (value === null) {
    throw new Error('Los hooks de auth necesitan AuthProvider');
  }
  return value;
}
