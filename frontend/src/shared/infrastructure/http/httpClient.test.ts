// Matriz de comportamiento del cliente HTTP (plan-frontend F2): un test por fila, con recuento de
// llamadas a `/auth/refresh` y `/auth/csrf`. Backend falso con MSW; `navigator.locks` con un doble.
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppError } from '@/shared/domain';

import { API, createAuthBackend, createFakeLocks, csrfInvalid, unauthenticated } from './__mocks__/authBackend';
import { createHttpClient, CSRF_HEADER, REFRESH_LOCK_NAME, type HttpClientOptions } from './httpClient';
import type { SessionFlag } from './sessionStore';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function memorySession(initial: boolean): SessionFlag & { value: boolean } {
  const flag = {
    value: initial,
    get: () => flag.value,
    set: (value: boolean) => {
      flag.value = value;
    },
  };
  return flag;
}

function setup(
  options: { hasSession?: boolean; backend?: Parameters<typeof createAuthBackend>[0] } & Omit<
    HttpClientOptions,
    'session'
  > = {},
) {
  const backend = createAuthBackend(options.backend);
  server.use(...backend.handlers);
  const session = memorySession(options.hasSession ?? false);
  const client = createHttpClient({ locks: null, ...options, session });
  const sessionEnded = vi.fn();
  client.onSessionEnded(sessionEnded);
  return { backend, client, session, sessionEnded, state: backend.state };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => {
      throw new Error('se esperaba un error');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

describe('matriz del cliente HTTP', () => {
  it('arranque: pide GET /auth/csrf una vez y guarda el token en memoria', async () => {
    const { client, state } = setup();

    await client.start();

    expect(state.csrfCalls).toBe(1);
    expect(client.csrfToken.get()).toBe('csrf-test-1');
  });

  it('arranque con access caducado y refresh vigente: el token sirve para el refresh (D-13)', async () => {
    const { client, state } = setup({ hasSession: true, backend: { accessValid: false } });
    await client.start();

    await expect(client.http.get('/items')).resolves.toMatchObject({ status: 200 });

    expect(state.csrfCalls).toBe(1);
    expect(state.refreshCalls).toBe(1);
  });

  it('mutación sin token: espera a obtenerlo y envía X-CSRF-Token; una sola GET /auth/csrf compartida', async () => {
    const { client, state } = setup();

    await Promise.all([client.http.post('/items', {}), client.http.post('/items', {}), client.http.post('/items', {})]);

    expect(state.csrfCalls).toBe(1);
    expect(state.itemCalls.map((call) => call.csrfHeader)).toEqual(['csrf-test-1', 'csrf-test-1', 'csrf-test-1']);
  });

  it('mutación sin token: también /auth/refresh espera al token y lo envía', async () => {
    const { client, state } = setup({ hasSession: true, backend: { accessValid: false } });

    await expect(client.http.get('/items')).resolves.toMatchObject({ status: 200 });

    expect(state.csrfCalls).toBe(1);
    expect(state.refreshCalls).toBe(1);
  });

  it.each(['put', 'patch', 'delete'] as const)('mutación %s: lleva X-CSRF-Token', async (method) => {
    const headers: (string | null)[] = [];
    const { client } = setup();
    server.use(
      http.all(`${API}/things`, ({ request }) => {
        headers.push(request.headers.get(CSRF_HEADER));
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await client.http.request({ method, url: '/things' });

    expect(headers).toEqual(['csrf-test-1']);
  });

  it('GET: no añade la cabecera aunque haya token en memoria', async () => {
    const { client, state } = setup();
    await client.start();

    await client.http.get('/items', { headers: { [CSRF_HEADER]: 'colado' } });

    expect(state.itemCalls).toEqual([{ method: 'GET', csrfHeader: null }]);
    expect(state.csrfCalls).toBe(1);
  });

  it('login o registro: el token recibido sustituye al de memoria; el refresh no lo cambia', async () => {
    const { client, state } = setup({ backend: { accessValid: false } });
    await client.start();

    // El backend fija la cookie del token vinculado y el adaptador sustituye el de memoria.
    state.csrfCookie = 'csrf-test-login';
    client.startSession('csrf-test-login');
    expect(client.hasSession()).toBe(true);

    await client.http.post('/items', {});

    expect(state.refreshCalls).toBe(1);
    expect(state.csrfCalls).toBe(1);
    expect(client.csrfToken.get()).toBe('csrf-test-login');
    expect(state.itemCalls.map((call) => call.csrfHeader)).toEqual(['csrf-test-login', 'csrf-test-login']);
  });

  it('login tardío: una GET /auth/csrf en curso no pisa el token del login', async () => {
    const { client, state } = setup();
    server.use(
      http.get(`${API}/auth/csrf`, () => {
        state.csrfCalls += 1;
        client.startSession('csrf-test-login');
        state.csrfCookie = 'csrf-test-login';
        return HttpResponse.json({ csrfToken: 'csrf-test-anonimo' });
      }),
    );

    await client.http.post('/items', {});

    expect(client.csrfToken.get()).toBe('csrf-test-login');
    expect(state.itemCalls.map((call) => call.csrfHeader)).toEqual(['csrf-test-login']);
  });

  it('logout: tras limpiar la sesión local pide un token nuevo', async () => {
    const { client, session, sessionEnded, state } = setup({ hasSession: true });
    await client.start();

    client.endSession();

    expect(session.value).toBe(false);
    expect(sessionEnded).toHaveBeenCalledTimes(1);
    expect(client.csrfToken.get()).toBeNull();
    await vi.waitFor(() => expect(client.csrfToken.get()).toBe('csrf-test-2'));
    expect(state.csrfCalls).toBe(2);
    expect(state.refreshCalls).toBe(0);
  });

  it('403 CSRF_INVALID: pide token nuevo y reintenta una sola vez', async () => {
    const { client, state } = setup();
    await client.start();
    state.csrfCookie = 'csrf-test-rotado';

    // La cookie ya no coincide: el primer intento da 403; el reintento lleva el token nuevo.
    await expect(client.http.post('/items', {})).resolves.toMatchObject({ status: 201 });

    expect(state.csrfCalls).toBe(2);
    expect(state.refreshCalls).toBe(0);
    expect(state.itemCalls.map((call) => call.csrfHeader)).toEqual(['csrf-test-1', 'csrf-test-2']);
  });

  it('403 CSRF_INVALID dos veces: el segundo se propaga como csrf', async () => {
    const { client, state } = setup();
    let calls = 0;
    server.use(
      http.post(`${API}/items`, () => {
        calls += 1;
        return csrfInvalid();
      }),
    );

    const error = await rejection(client.http.post('/items', {}));

    expect(error).toMatchObject({ kind: 'csrf', status: 403, code: 'CSRF_INVALID' });
    expect(calls).toBe(2);
    expect(state.csrfCalls).toBe(2);
    expect(state.refreshCalls).toBe(0);
  });

  it('403 CSRF_INVALID en el propio refresh: token nuevo y un solo reintento del refresh', async () => {
    const { client, state } = setup({ hasSession: true, backend: { accessValid: false } });
    await client.start();
    state.csrfCookie = 'csrf-test-rotado';

    await expect(client.http.get('/items')).resolves.toMatchObject({ status: 200 });

    expect(state.refreshCalls).toBe(2);
    expect(state.csrfCalls).toBe(2);
  });

  it('403 CSRF_INVALID en el refresh dos veces: se propaga sin terminar la sesión', async () => {
    const { client, session, sessionEnded, state } = setup({ hasSession: true, backend: { accessValid: false } });
    server.use(
      http.post(`${API}/auth/refresh`, () => {
        state.refreshCalls += 1;
        return csrfInvalid();
      }),
    );

    const error = await rejection(client.http.get('/items'));

    expect(error.kind).toBe('csrf');
    expect(state.refreshCalls).toBe(2);
    expect(state.csrfCalls).toBe(2);
    expect(session.value).toBe(true);
    expect(sessionEnded).not.toHaveBeenCalled();
  });

  it('403 con otro code: se propaga como forbidden y no se reintenta', async () => {
    const { client, state } = setup();
    let calls = 0;
    server.use(
      http.post(`${API}/items`, () => {
        calls += 1;
        return HttpResponse.json(
          { error: { code: 'FORBIDDEN', message: 'Sin permiso', details: [], requestId: 'req-1' } },
          { status: 403 },
        );
      }),
    );

    const error = await rejection(client.http.post('/items', {}));

    expect(error).toMatchObject({ kind: 'forbidden', code: 'FORBIDDEN', message: 'Sin permiso' });
    expect(calls).toBe(1);
    expect(state.csrfCalls).toBe(1);
    expect(state.refreshCalls).toBe(0);
  });

  it.each(['/auth/login', '/auth/register', '/auth/password/reset', '/auth/refresh', '/auth/logout'])(
    '401 en %s (D-23): no intenta refresh y se propaga',
    async (path) => {
      const { client, session, sessionEnded, state } = setup({ hasSession: true });
      let calls = 0;
      server.use(
        http.post(`${API}${path}`, () => {
          calls += 1;
          return unauthenticated();
        }),
      );

      const error = await rejection(client.http.post(path, {}));

      expect(error).toMatchObject({ kind: 'unauthorized', status: 401 });
      expect(calls).toBe(1);
      expect(state.refreshCalls).toBe(0);
      expect(state.csrfCalls).toBe(1);
      expect(session.value).toBe(true);
      expect(sessionEnded).not.toHaveBeenCalled();
    },
  );

  it('401 con hasSession en falso: no intenta refresh y se propaga como unauthorized', async () => {
    const { client, state } = setup({ hasSession: false, backend: { accessValid: false } });

    const error = await rejection(client.http.get('/items'));

    expect(error).toMatchObject({ kind: 'unauthorized', code: 'UNAUTHENTICATED' });
    expect(state.refreshCalls).toBe(0);
    expect(state.csrfCalls).toBe(0);
  });

  it('401 con hasSession verdadero: un único refresh y un reintento', async () => {
    const { client, state } = setup({ hasSession: true, backend: { accessValid: false } });

    await expect(client.http.post('/items', {})).resolves.toMatchObject({ status: 201 });

    expect(state.refreshCalls).toBe(1);
    expect(state.csrfCalls).toBe(1);
    expect(state.itemCalls).toHaveLength(2);
  });

  it('refresh correcto: cinco peticiones concurrentes con 401 producen un solo refresh y cinco reintentos', async () => {
    const { client, state } = setup({ hasSession: true, backend: { accessValid: false, refreshDelayMs: 20 } });

    const responses = await Promise.all([
      client.http.get('/items'),
      client.http.post('/items', {}),
      client.http.get('/items'),
      client.http.post('/items', {}),
      client.http.get('/items'),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 201, 200, 201, 200]);
    expect(state.refreshCalls).toBe(1);
    expect(state.csrfCalls).toBe(1);
    // Cinco intentos con 401 y cinco reintentos.
    expect(state.itemCalls).toHaveLength(10);
  });

  it('refresh correcto: una petición enviada antes y respondida después del refresh solo se reintenta', async () => {
    const { client, state } = setup({ hasSession: true, backend: { accessValid: false } });
    let releaseSlow: () => void = () => undefined;
    const slowReleased = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    let slowCalls = 0;
    server.use(
      http.get(`${API}/slow`, async () => {
        slowCalls += 1;
        if (slowCalls === 1) {
          await slowReleased;
          return unauthenticated();
        }
        return HttpResponse.json({ ok: true });
      }),
    );

    const slow = client.http.get('/slow');
    await client.http.get('/items');
    releaseSlow();

    await expect(slow).resolves.toMatchObject({ status: 200 });
    expect(state.refreshCalls).toBe(1);
    expect(slowCalls).toBe(2);
  });

  it('refresh con 401: fin de sesión, nuevo GET /auth/csrf y la petición falla como unauthorized', async () => {
    const { client, session, sessionEnded, state } = setup({
      hasSession: true,
      backend: { accessValid: false, refreshPlan: ['unauthorized'] },
    });
    await client.start();

    const results = await Promise.allSettled([client.http.get('/items'), client.http.post('/items', {})]);

    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    for (const result of results) {
      expect(result.status === 'rejected' && result.reason).toMatchObject({ kind: 'unauthorized' });
    }
    expect(state.refreshCalls).toBe(1);
    expect(session.value).toBe(false);
    expect(sessionEnded).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(state.csrfCalls).toBe(2));
    expect(client.csrfToken.get()).toBe('csrf-test-2');
  });

  it('refresh con 429: error temporal, la sesión sigue y la petición falla como rateLimited', async () => {
    const { client, session, sessionEnded, state } = setup({
      hasSession: true,
      backend: { accessValid: false, refreshPlan: ['rateLimited'] },
    });

    const error = await rejection(client.http.get('/items'));

    expect(error).toMatchObject({ kind: 'rateLimited', status: 429, retryAfter: 42 });
    expect(state.refreshCalls).toBe(1);
    expect(state.csrfCalls).toBe(1);
    expect(session.value).toBe(true);
    expect(sessionEnded).not.toHaveBeenCalled();
  });

  it.each([
    ['serverHtml', 'server'],
    ['networkError', 'network'],
  ] as const)('refresh con %s: error temporal (D-22), hasSession no cambia', async (behaviour, kind) => {
    const { client, session, sessionEnded, state } = setup({
      hasSession: true,
      backend: { accessValid: false, refreshPlan: [behaviour] },
    });

    const error = await rejection(client.http.get('/items'));

    expect(error.kind).toBe(kind);
    expect(state.refreshCalls).toBe(1);
    expect(session.value).toBe(true);
    expect(sessionEnded).not.toHaveBeenCalled();
  });

  it('tras un refresh temporal fallido, el siguiente 401 vuelve a intentar refresh', async () => {
    const { client, state } = setup({
      hasSession: true,
      backend: { accessValid: false, refreshPlan: ['rateLimited', 'ok'] },
    });

    await rejection(client.http.get('/items'));
    await expect(client.http.get('/items')).resolves.toMatchObject({ status: 200 });

    expect(state.refreshCalls).toBe(2);
  });

  it('reintento tras refresh con 401: se propaga sin un segundo refresh', async () => {
    const { client, session, sessionEnded, state } = setup({ hasSession: true, backend: { accessValid: false } });
    let calls = 0;
    server.use(
      http.get(`${API}/always-401`, () => {
        calls += 1;
        return unauthenticated();
      }),
    );

    const error = await rejection(client.http.get('/always-401'));

    expect(error.kind).toBe('unauthorized');
    expect(calls).toBe(2);
    expect(state.refreshCalls).toBe(1);
    expect(session.value).toBe(true);
    expect(sessionEnded).not.toHaveBeenCalled();
  });
});

describe('coordinación entre pestañas (D-24)', () => {
  it('usa el bloqueo taskmk:auth-refresh', async () => {
    const locks = createFakeLocks();
    const { client } = setup({ hasSession: true, locks, backend: { accessValid: false } });

    await client.http.get('/items');

    expect(locks.granted).toEqual([REFRESH_LOCK_NAME]);
  });

  it('dos clientes simultáneos con el mismo doble de locks producen un solo refresh', async () => {
    const locks = createFakeLocks();
    const { client: tabA, state } = setup({
      hasSession: true,
      locks,
      backend: { accessValid: false, refreshDelayMs: 30 },
    });
    // Segunda pestaña: mismo backend (mismas cookies), memoria y cola propias.
    const tabB = createHttpClient({ locks, session: memorySession(true) });

    const responses = await Promise.all([tabA.http.get('/items'), tabB.http.get('/items')]);

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(state.refreshCalls).toBe(1);
    expect(locks.unavailable).toEqual([REFRESH_LOCK_NAME]);
    // Dos 401 y dos reintentos.
    expect(state.itemCalls).toHaveLength(4);
  });

  it('la pestaña que esperó reintenta primero y, si vuelve a dar 401, hace su único refresh', async () => {
    const locks = createFakeLocks();
    const { client: tabA, state } = setup({
      hasSession: true,
      locks,
      backend: { accessValid: false, refreshDelayMs: 30, refreshPlan: ['rateLimited', 'ok'] },
    });
    const tabB = createHttpClient({ locks, session: memorySession(true) });

    const [resultA, resultB] = await Promise.allSettled([tabA.http.get('/items'), tabB.http.get('/items')]);

    // A falla con el 429 de su refresh; B esperó, reintentó (401) y refrescó bajo el bloqueo.
    expect(resultA.status === 'rejected' && resultA.reason).toMatchObject({ kind: 'rateLimited' });
    expect(resultB.status === 'fulfilled' && resultB.value.status).toBe(200);
    expect(state.refreshCalls).toBe(2);
    // A: 401. B: 401, reintento tras esperar (401) y reintento tras su refresh (200).
    expect(state.itemCalls).toHaveLength(4);
  });

  it('sin navigator.locks: solo la cola interna', async () => {
    const { client, state } = setup({ hasSession: true, locks: null, backend: { accessValid: false } });

    await Promise.all([client.http.get('/items'), client.http.get('/items')]);

    expect(state.refreshCalls).toBe(1);
  });
});

describe('higiene de los errores', () => {
  it('un AppError no arrastra la configuración ni el token CSRF de la petición', async () => {
    const { client } = setup();
    server.use(http.post(`${API}/items`, () => csrfInvalid()));

    const error = await rejection(client.http.post('/items', {}));

    expect(JSON.stringify(error)).not.toContain('csrf-test-');
    expect(String(error.stack)).not.toContain('csrf-test-');
    expect(Object.keys(error)).not.toContain('config');
  });
});
