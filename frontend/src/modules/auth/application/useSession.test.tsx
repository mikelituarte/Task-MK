// useSession (plan-frontend F4, tarea 3), con el cliente HTTP real y recuento de llamadas.
import { renderHook, waitFor } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createAuthHarness, currentHasSession } from '../infrastructure/__mocks__/authHarness';
import { createAuthServer, errorResponse, TEST_USER } from '../infrastructure/__mocks__/authServer';

import { authKeys } from './authKeys';
import { useSession } from './useSession';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup(hasSession: boolean, initial: Parameters<typeof createAuthServer>[0] = {}) {
  const backend = createAuthServer(initial);
  server.use(...backend.handlers);
  const harness = createAuthHarness({ hasSession });
  const hook = renderHook(() => useSession(), { wrapper: harness.Wrapper });
  return { ...harness, backend, hook };
}

describe('useSession', () => {
  it('una visita anónima no llama a /auth/me ni a /auth/refresh', async () => {
    const { backend, hook } = setup(false);

    expect(hook.result.current).toEqual({ status: 'anonymous', user: undefined });
    // Margen para que una petición indebida llegue al backend falso.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(backend.state.calls.me).toBe(0);
    expect(backend.state.calls.refresh).toBe(0);
  });

  it('con hasSession pide /auth/me: loading y después authenticated con el usuario', async () => {
    const { backend, hook, queryClient } = setup(true, { accessValid: true });

    expect(hook.result.current.status).toBe('loading');
    await waitFor(() => expect(hook.result.current).toEqual({ status: 'authenticated', user: TEST_USER }));
    expect(queryClient.getQueryData(authKeys.me())).toEqual(TEST_USER);
    expect(backend.state.calls.me).toBe(1);
    expect(currentHasSession()).toBe(true);
  });

  it('con el access caducado, un refresh correcto mantiene la sesión', async () => {
    const { backend, hook } = setup(true, { accessValid: false, refreshValid: true });

    await waitFor(() => expect(hook.result.current.status).toBe('authenticated'));
    expect(backend.state.calls.refresh).toBe(1);
    expect(backend.state.calls.me).toBe(2);
  });

  it('un 401 definitivo (refresh con 401) pone hasSession en falso y termina la sesión una vez', async () => {
    const { backend, hook, sessionEnded } = setup(true, { accessValid: false, refreshValid: false });

    await waitFor(() => expect(hook.result.current.status).toBe('anonymous'));
    expect(currentHasSession()).toBe(false);
    expect(backend.state.calls.refresh).toBe(1);
    expect(sessionEnded).toHaveBeenCalledTimes(1);
  });

  it('un 401 de /auth/me tras un refresh correcto (cuenta bloqueada) también termina la sesión', async () => {
    const { backend, hook, sessionEnded } = setup(true, {
      refreshValid: true,
      override: { me: () => errorResponse(401, 'UNAUTHENTICATED') },
    });

    await waitFor(() => expect(hook.result.current.status).toBe('anonymous'));
    expect(currentHasSession()).toBe(false);
    expect(backend.state.calls.refresh).toBe(1);
    expect(sessionEnded).toHaveBeenCalledTimes(1);
  });

  it('un 429 es temporal: la sesión sigue (D-22)', async () => {
    const { hook, sessionEnded } = setup(true, {
      override: { me: () => errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '5' } }) },
    });

    await waitFor(() => expect(hook.result.current).toEqual({ status: 'authenticated', user: undefined }));
    expect(currentHasSession()).toBe(true);
    expect(sessionEnded).not.toHaveBeenCalled();
  });

  it('al terminar la sesión desde fuera, pasa a anonymous', async () => {
    const { hook, httpClient } = setup(true, { accessValid: true });
    await waitFor(() => expect(hook.result.current.status).toBe('authenticated'));

    httpClient.endSession();

    await waitFor(() => expect(hook.result.current.status).toBe('anonymous'));
  });
});
