// QueryClient de la aplicación (plan-frontend F2, tarea 4).
//
// Solo se reintentan las consultas que fallan por `network` o `server`: un 4xx no cambia al
// repetirlo, y una respuesta `contract` tampoco. Las mutaciones nunca se reintentan solas.
import { QueryClient } from '@tanstack/react-query';

import { isAppError } from '@/shared/domain';

export const MAX_QUERY_RETRIES = 3;

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  return failureCount < MAX_QUERY_RETRIES && isAppError(error) && (error.kind === 'network' || error.kind === 'server');
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetryQuery },
      mutations: { retry: false },
    },
  });
}
