// Puerto SessionState sobre el cliente HTTP de F2 y su indicador `hasSession` persistido.
import { useSessionStore, type HttpClient } from '@/shared/infrastructure/http';

import type { SessionState } from '../domain';

export function createHttpSessionState(client: Pick<HttpClient, 'hasSession' | 'endSession'>): SessionState {
  return {
    hasSession: () => client.hasSession(),
    subscribe: (listener) => useSessionStore.subscribe(listener),
    end: () => client.endSession(),
  };
}
