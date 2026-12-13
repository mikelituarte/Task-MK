// Mutaciones de auth (plan-frontend F4, tareas 3, 6 y 7), con el cliente HTTP real y MSW.
import { act, renderHook, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AppError } from '@/shared/domain';

import { createAuthHarness, currentHasSession } from '../infrastructure/__mocks__/authHarness';
import {
  API,
  createAuthServer,
  errorResponse,
  TEST_NEW_SECRET,
  TEST_SECRET,
  TEST_USER,
  VALID_LINK_TOKEN,
} from '../infrastructure/__mocks__/authServer';

import { authKeys } from './authKeys';
import {
  useChangePassword,
  useDeleteAccount,
  useLogin,
  useLogout,
  useRegister,
  useRegisterPreview,
  useResetPassword,
  useRevokeAllSessions,
} from './mutations';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup<Result>(hook: () => Result, hasSession: boolean, initial: Parameters<typeof createAuthServer>[0] = {}) {
  const backend = createAuthServer(initial);
  server.use(...backend.handlers);
  const harness = createAuthHarness({ hasSession });
  // Un dato de sesión en caché, para comprobar que el fin de sesión lo borra.
  harness.queryClient.setQueryData(['projects', 'list'], ['p1']);
  const rendered = renderHook(hook, { wrapper: harness.Wrapper });
  return { ...harness, backend, result: rendered.result };
}

async function failure(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => {
      throw new Error('se esperaba un error');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

const hasSession = () => currentHasSession();

describe('useLogin', () => {
  it('inicia sesión, guarda el usuario en ["auth","me"] y sustituye el token CSRF', async () => {
    const { backend, httpClient, queryClient, result } = setup(() => useLogin(), false);

    await act(() => result.current.mutateAsync({ email: TEST_USER.email, password: TEST_SECRET }));

    expect(hasSession()).toBe(true);
    expect(queryClient.getQueryData(authKeys.me())).toEqual(TEST_USER);
    expect(httpClient.csrfToken.get()).toBe(backend.state.csrfCookie);
  });

  it('un 401 en login no dispara refresh, aunque quedara un hasSession antiguo (SEC-044)', async () => {
    const { backend, result, sessionEnded } = setup(() => useLogin(), true, { refreshValid: true });

    const error = await failure(result.current.mutateAsync({ email: TEST_USER.email, password: TEST_NEW_SECRET }));

    expect(error.code).toBe('INVALID_CREDENTIALS');
    expect(backend.state.calls.login).toBe(1);
    expect(backend.state.calls.refresh).toBe(0);
    expect(sessionEnded).not.toHaveBeenCalled();
  });

  it('un 429 conserva Retry-After para el mensaje de espera (D-40)', async () => {
    const { result } = setup(() => useLogin(), false, {
      override: { login: () => errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '120' } }) },
    });
    const error = await failure(result.current.mutateAsync({ email: TEST_USER.email, password: TEST_SECRET }));
    expect(error.kind).toBe('rateLimited');
    expect(error.retryAfter).toBe(120);
  });

  it('un 403 CSRF_INVALID pide un token nuevo y reintenta una vez (REQ-C01)', async () => {
    const { backend, result } = setup(() => useLogin(), false, { csrfCookie: 'csrf-caducado' });
    let rejected = false;
    server.use(
      http.post(`${API}/auth/login`, () => {
        if (!rejected) {
          rejected = true;
          return errorResponse(403, 'CSRF_INVALID');
        }
        return undefined;
      }),
    );

    await act(() => result.current.mutateAsync({ email: TEST_USER.email, password: TEST_SECRET }));

    expect(hasSession()).toBe(true);
    expect(backend.state.calls.csrf).toBe(2);
  });
});

describe('useRegisterPreview', () => {
  it('devuelve el email de la invitación sin consumirla', async () => {
    const { backend, result } = setup(() => useRegisterPreview(VALID_LINK_TOKEN), false);
    await waitFor(() => expect(result.current.data).toBe(TEST_USER.email));
    expect(backend.state.calls.preview).toBe(1);
    expect(backend.state.calls.register).toBe(0);
  });

  it('sin token no pide nada', async () => {
    const { backend } = setup(() => useRegisterPreview(null), false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(backend.state.calls.preview).toBe(0);
  });

  it('un token no válido da ACCOUNT_TOKEN_INVALID', async () => {
    const { result } = setup(() => useRegisterPreview('otro-token'), false);
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect((result.current.error as AppError).code).toBe('ACCOUNT_TOKEN_INVALID');
  });

  it('el token no forma parte de ninguna query key', async () => {
    const { queryClient, result } = setup(() => useRegisterPreview(VALID_LINK_TOKEN), false);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const keys = queryClient
      .getQueryCache()
      .getAll()
      .map((query) => JSON.stringify(query.queryKey));
    expect(keys.join(' ')).not.toContain(VALID_LINK_TOKEN);
  });
});

describe('useRegister', () => {
  it('crea la cuenta e inicia sesión con el usuario en caché', async () => {
    const { queryClient, result } = setup(() => useRegister(), false);
    await act(() =>
      result.current.mutateAsync({ token: VALID_LINK_TOKEN, name: TEST_USER.name, password: TEST_SECRET }),
    );
    expect(hasSession()).toBe(true);
    expect(queryClient.getQueryData(authKeys.me())).toEqual(TEST_USER);
  });

  it.each([
    [422, 'ACCOUNT_TOKEN_INVALID'],
    [409, 'EMAIL_ALREADY_REGISTERED'],
  ])('un %s %s no inicia sesión', async (status, code) => {
    const { result } = setup(() => useRegister(), false, { override: { register: () => errorResponse(status, code) } });
    const error = await failure(
      result.current.mutateAsync({ token: VALID_LINK_TOKEN, name: 'Ana', password: TEST_SECRET }),
    );
    expect(error.code).toBe(code);
    expect(hasSession()).toBe(false);
  });
});

describe('useLogout', () => {
  it('cierra la sesión: POST /auth/logout, hasSession a falso, caché vacía y CSRF anónimo nuevo', async () => {
    const { backend, queryClient, result, sessionEnded } = setup(() => useLogout(), true, { accessValid: true });
    await act(() => result.current.mutateAsync());

    expect(backend.state.calls.logout).toBe(1);
    expect(hasSession()).toBe(false);
    expect(sessionEnded).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(['projects', 'list'])).toBeUndefined();
    // Tras el logout se pide un token CSRF anónimo nuevo.
    await waitFor(() => expect(backend.state.requests.at(-1)?.route).toBe('csrf'));
    const routes = backend.state.requests.map((r) => r.route);
    expect(routes.lastIndexOf('csrf')).toBeGreaterThan(routes.indexOf('logout'));
  });

  it.each([
    ['un 500', () => errorResponse(500, 'INTERNAL_ERROR')],
    ['un error de red', () => HttpResponse.error()],
  ])('limpia la sesión local aunque la petición falle con %s (SEC-001)', async (_name, response) => {
    const { queryClient, result, sessionEnded } = setup(() => useLogout(), true, {
      accessValid: true,
      override: { logout: response },
    });

    await act(() => result.current.mutateAsync());

    expect(hasSession()).toBe(false);
    expect(sessionEnded).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(['projects', 'list'])).toBeUndefined();
  });

  it('un 401 en logout no dispara refresh (D-23)', async () => {
    const { backend, result } = setup(() => useLogout(), true, {
      refreshValid: true,
      override: { logout: () => errorResponse(401, 'UNAUTHENTICATED') },
    });
    await act(() => result.current.mutateAsync());
    expect(backend.state.calls.refresh).toBe(0);
    expect(hasSession()).toBe(false);
  });
});

describe('useChangePassword', () => {
  it('cambia la contraseña y la sesión actual continúa (REQ-A05)', async () => {
    const { backend, queryClient, result, sessionEnded } = setup(() => useChangePassword(), true, {
      accessValid: true,
    });

    await act(() => result.current.mutateAsync({ currentPassword: TEST_SECRET, newPassword: TEST_NEW_SECRET }));

    expect(backend.state.calls.changePassword).toBe(1);
    expect(hasSession()).toBe(true);
    expect(sessionEnded).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(['projects', 'list'])).toEqual(['p1']);
  });

  it('la contraseña actual errónea da 422 sin refresh ni fin de sesión (D-15)', async () => {
    const { backend, result, sessionEnded } = setup(() => useChangePassword(), true, { accessValid: true });
    const error = await failure(result.current.mutateAsync({ currentPassword: 'mal', newPassword: TEST_NEW_SECRET }));
    expect(error.code).toBe('INVALID_CURRENT_PASSWORD');
    expect(backend.state.calls.refresh).toBe(0);
    expect(sessionEnded).not.toHaveBeenCalled();
  });

  it('un 400 conserva los details para asignarlos al campo', async () => {
    const details = [{ field: 'newPassword', message: 'La contraseña es demasiado común.' }];
    const { result } = setup(() => useChangePassword(), true, {
      accessValid: true,
      override: { changePassword: () => errorResponse(400, 'VALIDATION_ERROR', { details }) },
    });
    const error = await failure(
      result.current.mutateAsync({ currentPassword: TEST_SECRET, newPassword: TEST_NEW_SECRET }),
    );
    expect(error.details).toEqual(details);
  });
});

describe('useResetPassword', () => {
  it('fija la contraseña sin crear sesión (D-21)', async () => {
    const { backend, result } = setup(() => useResetPassword(), false);
    await act(() => result.current.mutateAsync({ token: VALID_LINK_TOKEN, password: TEST_NEW_SECRET }));
    expect(backend.state.calls.reset).toBe(1);
    expect(hasSession()).toBe(false);
  });

  it('un token no válido da ACCOUNT_TOKEN_INVALID', async () => {
    const { result } = setup(() => useResetPassword(), false);
    const error = await failure(result.current.mutateAsync({ token: 'otro-token', password: TEST_NEW_SECRET }));
    expect(error.code).toBe('ACCOUNT_TOKEN_INVALID');
  });
});

describe('useRevokeAllSessions', () => {
  it('tras el éxito ejecuta el flujo de logout (D-20)', async () => {
    const { backend, queryClient, result, sessionEnded } = setup(() => useRevokeAllSessions(), true, {
      accessValid: true,
    });
    await act(() => result.current.mutateAsync());
    expect(backend.state.calls.revokeAll).toBe(1);
    expect(hasSession()).toBe(false);
    expect(sessionEnded).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(['projects', 'list'])).toBeUndefined();
  });

  it('un error temporal no termina la sesión', async () => {
    const { result, sessionEnded } = setup(() => useRevokeAllSessions(), true, {
      accessValid: true,
      override: { revokeAll: () => errorResponse(500, 'INTERNAL_ERROR') },
    });
    expect((await failure(result.current.mutateAsync())).kind).toBe('server');
    expect(hasSession()).toBe(true);
    expect(sessionEnded).not.toHaveBeenCalled();
  });
});

describe('useDeleteAccount (contrato pendiente de H8)', () => {
  it('tras el éxito ejecuta el flujo de logout', async () => {
    const { backend, result, sessionEnded } = setup(() => useDeleteAccount(), true, { accessValid: true });
    await act(() => result.current.mutateAsync(TEST_SECRET));
    expect(backend.state.requests.find((r) => r.route === 'deleteMe')?.body).toEqual({ currentPassword: TEST_SECRET });
    expect(hasSession()).toBe(false);
    expect(sessionEnded).toHaveBeenCalledTimes(1);
  });

  it.each(['INVALID_CURRENT_PASSWORD', 'LAST_OWNER'])('un 422 %s no termina la sesión', async (code) => {
    const { result, sessionEnded } = setup(() => useDeleteAccount(), true, {
      accessValid: true,
      override: { deleteMe: () => errorResponse(422, code) },
    });
    expect((await failure(result.current.mutateAsync(TEST_SECRET))).code).toBe(code);
    expect(hasSession()).toBe(true);
    expect(sessionEnded).not.toHaveBeenCalled();
  });
});
