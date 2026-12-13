// Adaptador HTTP de auth (plan-frontend F4, tarea 2; §6.2): cada operación con MSW, su error y al
// menos una respuesta que incumple el contrato.
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AppError } from '@/shared/domain';
import { createHttpClient, useSessionStore } from '@/shared/infrastructure/http';

import {
  API,
  createAuthServer,
  errorResponse,
  TEST_NEW_SECRET,
  TEST_SECRET,
  TEST_USER,
  VALID_LINK_TOKEN,
} from './__mocks__/authServer';
import { createAxiosAuthRepository } from './AxiosAuthRepository';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup(initial: Parameters<typeof createAuthServer>[0] = {}, hasSession = false) {
  useSessionStore.setState({ hasSession });
  const backend = createAuthServer(initial);
  server.use(...backend.handlers);
  const client = createHttpClient({ locks: null });
  return { backend, client, repository: createAxiosAuthRepository(client) };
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

describe('AxiosAuthRepository', () => {
  it('getCurrentUser devuelve el usuario de GET /auth/me', async () => {
    const { repository } = setup({ accessValid: true }, true);
    await expect(repository.getCurrentUser()).resolves.toEqual(TEST_USER);
  });

  it('getCurrentUser rechaza con contract si la respuesta no cumple el esquema', async () => {
    const { repository } = setup({ accessValid: true }, true);
    server.use(http.get(`${API}/auth/me`, () => HttpResponse.json({ id: 'no-es-un-id', email: 'x' })));
    expect((await rejection(repository.getCurrentUser())).kind).toBe('contract');
  });

  it('login entrega el csrfToken de la respuesta al cliente HTTP y marca hasSession', async () => {
    const { backend, client, repository } = setup();

    await expect(repository.login({ email: TEST_USER.email, password: TEST_SECRET })).resolves.toEqual(TEST_USER);

    expect(client.hasSession()).toBe(true);
    expect(client.csrfToken.get()).toBe(backend.state.csrfCookie);
    expect(client.csrfToken.get()).toMatch(/^csrf-session-/u);
    // La siguiente mutación usa el token vinculado, no el anónimo (REQ-C01, REQ-C02).
    await repository.changePassword({ currentPassword: TEST_SECRET, newPassword: TEST_NEW_SECRET });
    expect(backend.state.requests.at(-1)?.headers['x-csrf-token']).toBe(backend.state.csrfCookie);
  });

  it('login con credenciales erróneas da unauthorized y no toca la sesión', async () => {
    const { client, repository } = setup();
    const error = await rejection(repository.login({ email: TEST_USER.email, password: TEST_NEW_SECRET }));
    expect(error.kind).toBe('unauthorized');
    expect(error.code).toBe('INVALID_CREDENTIALS');
    expect(client.hasSession()).toBe(false);
  });

  it('login sin csrfToken en la respuesta da contract y no inicia sesión', async () => {
    const { client, repository } = setup();
    server.use(http.post(`${API}/auth/login`, () => HttpResponse.json({ user: TEST_USER })));
    expect((await rejection(repository.login({ email: TEST_USER.email, password: TEST_SECRET }))).kind).toBe(
      'contract',
    );
    expect(client.hasSession()).toBe(false);
  });

  it('previewInvite envía el token en el cuerpo y devuelve el email', async () => {
    const { backend, repository } = setup();
    await expect(repository.previewInvite(VALID_LINK_TOKEN)).resolves.toBe(TEST_USER.email);
    const request = backend.state.requests.find((r) => r.route === 'preview');
    expect(request?.body).toEqual({ token: VALID_LINK_TOKEN });
    expect(request?.url).not.toContain(VALID_LINK_TOKEN);
    expect(Object.values(request?.headers ?? {}).join(' ')).not.toContain(VALID_LINK_TOKEN);
  });

  it('previewInvite con un token no válido da business ACCOUNT_TOKEN_INVALID', async () => {
    const { repository } = setup();
    const error = await rejection(repository.previewInvite('otro-token'));
    expect(error.kind).toBe('business');
    expect(error.code).toBe('ACCOUNT_TOKEN_INVALID');
  });

  it('register envía token, nombre y contraseña en el cuerpo e inicia sesión', async () => {
    const { backend, client, repository } = setup();
    await expect(
      repository.register({ token: VALID_LINK_TOKEN, name: TEST_USER.name, password: TEST_SECRET }),
    ).resolves.toEqual(TEST_USER);
    const request = backend.state.requests.find((r) => r.route === 'register');
    expect(request?.body).toEqual({ token: VALID_LINK_TOKEN, name: TEST_USER.name, password: TEST_SECRET });
    expect(request?.url).not.toContain(VALID_LINK_TOKEN);
    expect(client.hasSession()).toBe(true);
    expect(client.csrfToken.get()).toBe(backend.state.csrfCookie);
  });

  it('register con email ya registrado da conflict', async () => {
    const { repository } = setup({ override: { register: () => errorResponse(409, 'EMAIL_ALREADY_REGISTERED') } });
    const error = await rejection(repository.register({ token: VALID_LINK_TOKEN, name: 'Ana', password: TEST_SECRET }));
    expect(error.kind).toBe('conflict');
    expect(error.code).toBe('EMAIL_ALREADY_REGISTERED');
  });

  it('logout hace POST /auth/logout', async () => {
    const { backend, repository } = setup({ accessValid: true }, true);
    await repository.logout();
    expect(backend.state.calls.logout).toBe(1);
  });

  it('changePassword con la contraseña actual errónea da business INVALID_CURRENT_PASSWORD', async () => {
    const { repository } = setup({ accessValid: true }, true);
    const error = await rejection(repository.changePassword({ currentPassword: 'mal', newPassword: TEST_NEW_SECRET }));
    expect(error.kind).toBe('business');
    expect(error.code).toBe('INVALID_CURRENT_PASSWORD');
  });

  it('resetPassword envía el token en el cuerpo y no inicia sesión', async () => {
    const { backend, client, repository } = setup();
    await repository.resetPassword({ token: VALID_LINK_TOKEN, password: TEST_NEW_SECRET });
    const request = backend.state.requests.find((r) => r.route === 'reset');
    expect(request?.body).toEqual({ token: VALID_LINK_TOKEN, password: TEST_NEW_SECRET });
    expect(request?.url).not.toContain(VALID_LINK_TOKEN);
    expect(client.hasSession()).toBe(false);
  });

  it('revokeAllSessions hace POST /auth/sessions/revoke-all', async () => {
    const { backend, repository } = setup({ accessValid: true }, true);
    await repository.revokeAllSessions();
    expect(backend.state.calls.revokeAll).toBe(1);
  });

  it('deleteAccount hace DELETE /auth/me con { currentPassword } (pendiente de H8)', async () => {
    const { backend, repository } = setup({ accessValid: true }, true);
    await repository.deleteAccount(TEST_SECRET);
    const request = backend.state.requests.find((r) => r.route === 'deleteMe');
    expect(request?.method).toBe('DELETE');
    expect(request?.body).toEqual({ currentPassword: TEST_SECRET });
  });

  it('deleteAccount siendo el último owner da business LAST_OWNER', async () => {
    const { repository } = setup(
      { accessValid: true, override: { deleteMe: () => errorResponse(422, 'LAST_OWNER') } },
      true,
    );
    expect((await rejection(repository.deleteAccount(TEST_SECRET))).code).toBe('LAST_OWNER');
  });
});
