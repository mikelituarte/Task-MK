import { describe, expect, it, vi } from 'vitest';

import { createHttpClient } from '@/shared/infrastructure/http';

import { LOGIN_PATH, registerSessionEndedReaction } from './sessionEnded';

function setup() {
  let hasSession = true;
  const httpClient = createHttpClient({
    locks: null,
    session: { get: () => hasSession, set: (value) => (hasSession = value) },
  });
  // El fin de sesión pide un token CSRF nuevo; aquí no interesa la petición.
  vi.spyOn(httpClient.http, 'get').mockResolvedValue({ data: { csrfToken: 'token-de-prueba' } });
  const queryClient = { clear: vi.fn() };
  const navigate = vi.fn();
  const resetStore = vi.fn();
  const unregister = registerSessionEndedReaction({ httpClient, queryClient, navigate, resetStores: [resetStore] });
  return { httpClient, queryClient, navigate, resetStore, unregister, hasSession: () => hasSession };
}

describe('reacción a «sesión terminada»', () => {
  it('vacía la caché, resetea los stores y redirige a /login', () => {
    const { httpClient, queryClient, navigate, resetStore, hasSession } = setup();

    httpClient.endSession();

    expect(hasSession()).toBe(false);
    expect(queryClient.clear).toHaveBeenCalledTimes(1);
    expect(resetStore).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledExactlyOnceWith(LOGIN_PATH);
  });

  it('deja de reaccionar al retirarla', () => {
    const { httpClient, queryClient, navigate, unregister } = setup();

    unregister();
    httpClient.endSession();

    expect(queryClient.clear).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
