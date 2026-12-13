// API pública del módulo auth (plan-frontend §3.1). No exporta páginas (D-35).
import type { HttpClient } from '@/shared/infrastructure/http';

import type { AuthDependencies } from './application';
import { createAxiosAuthRepository, createHttpSessionState } from './infrastructure';

export type { User } from './domain';
export {
  AuthProvider,
  useHasSession,
  useLogout,
  useSession,
  type AuthDependencies,
  type SessionStatus,
  type SessionView,
} from './application';

// Dependencias reales del módulo sobre el cliente HTTP compartido.
export function createAuthDependencies(
  client: Pick<HttpClient, 'http' | 'startSession' | 'endSession' | 'hasSession'>,
): AuthDependencies {
  return { repository: createAxiosAuthRepository(client), session: createHttpSessionState(client) };
}
