// Reacción a «sesión terminada» (plan-frontend §3.4, D-06; matriz de F2, fila «Refresh con 401»).
//
// El cliente HTTP ya ha puesto `hasSession` a falso y ha pedido un token CSRF nuevo. Aquí se hace
// lo que `shared` no puede hacer: vaciar la caché de React Query, resetear los stores con datos de
// la sesión y redirigir a `/login`.
import type { QueryClient } from '@tanstack/react-query';

import type { HttpClient } from '@/shared/infrastructure/http';

export const LOGIN_PATH = '/login';

export interface SessionEndedDeps {
  readonly httpClient: Pick<HttpClient, 'onSessionEnded'>;
  readonly queryClient: Pick<QueryClient, 'clear'>;
  readonly navigate: (to: string) => void;
  // Stores de UI ligados a la sesión. El tema no se resetea: es una preferencia del dispositivo.
  readonly resetStores?: readonly (() => void)[];
}

// Registra la reacción. Devuelve la función que la retira.
export function registerSessionEndedReaction({
  httpClient,
  queryClient,
  navigate,
  resetStores = [],
}: SessionEndedDeps): () => void {
  return httpClient.onSessionEnded(() => {
    queryClient.clear();
    for (const reset of resetStores) {
      reset();
    }
    navigate(LOGIN_PATH);
  });
}
