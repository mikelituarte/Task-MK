// Providers para los tests de `app` (rutas, layouts): React Query y un módulo auth falso, inyectado
// por su Context público (plan-frontend §6.2: sin mocks de módulos). No lo importa el código de la
// aplicación, así que no llega al build.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { AuthProvider, type AuthDependencies, type User } from '@/modules/auth';
import { AppError } from '@/shared/domain';

type Repository = AuthDependencies['repository'];

export const TEST_USER: User = { id: '0123456789abcdef01234567', email: 'ana@example.com', name: 'Ana' };

const unavailable = () => Promise.reject(new AppError({ kind: 'network', message: 'sin red en el test' }));

export function createTestAuth(options: { hasSession?: boolean; repository?: Partial<Repository> } = {}) {
  let hasSession = options.hasSession ?? false;
  const listeners = new Set<() => void>();
  const setHasSession = (value: boolean) => {
    hasSession = value;
    listeners.forEach((listener) => listener());
  };
  const repository: Repository = {
    getCurrentUser: () => Promise.resolve(TEST_USER),
    login: unavailable,
    previewInvite: unavailable,
    register: unavailable,
    logout: () => Promise.resolve(),
    changePassword: unavailable,
    resetPassword: unavailable,
    revokeAllSessions: unavailable,
    deleteAccount: unavailable,
    ...options.repository,
  };
  const deps: AuthDependencies = {
    repository,
    session: {
      hasSession: () => hasSession,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      end: () => setHasSession(false),
    },
  };
  return { deps, setHasSession };
}

export function TestProviders({ children, auth }: { children: ReactNode; auth?: AuthDependencies }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider value={auth ?? createTestAuth().deps}>{children}</AuthProvider>
    </QueryClientProvider>
  );
}
