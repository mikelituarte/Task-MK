// Login (plan-frontend F4, tareas 4 y 8): mensaje genérico, espera con Retry-After y sin refresh.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { Toaster } from '@/shared/ui/sonner';

import { renderAuthRoutes, currentHasSession } from '../../infrastructure/__mocks__/authHarness';
import {
  createAuthServer,
  errorResponse,
  TEST_NEW_SECRET,
  TEST_SECRET,
  TEST_USER,
} from '../../infrastructure/__mocks__/authServer';
import { authTexts } from '../texts';

import { LoginPage } from './LoginPage';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup(initial: Parameters<typeof createAuthServer>[0] = {}, hasSession = false) {
  const backend = createAuthServer(initial);
  server.use(...backend.handlers);
  const rendered = renderAuthRoutes([{ path: '/login', element: <LoginPage /> }], '/login', {
    hasSession,
    extra: <Toaster />,
  });
  return { ...rendered, backend };
}

async function submit(email: string, secret: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(authTexts.fields.email), email);
  await user.type(screen.getByLabelText(authTexts.fields.password), secret);
  await user.click(screen.getByRole('button', { name: authTexts.login.submit }));
}

describe('LoginPage', () => {
  it('con credenciales correctas inicia sesión', async () => {
    const { backend } = setup();
    await submit(TEST_USER.email, TEST_SECRET);
    await waitFor(() => expect(currentHasSession()).toBe(true));
    expect(backend.state.requests.find((r) => r.route === 'login')?.body).toEqual({
      email: TEST_USER.email,
      password: TEST_SECRET,
    });
  });

  it('un 401 muestra el mensaje genérico (no el del backend) y no dispara refresh', async () => {
    const { backend } = setup({ refreshValid: true }, true);
    await submit(TEST_USER.email, TEST_NEW_SECRET);

    expect(await screen.findByText(authTexts.login.invalidCredentials)).toBeInTheDocument();
    expect(screen.queryByText(/Mensaje del backend/u)).not.toBeInTheDocument();
    expect(backend.state.calls.refresh).toBe(0);
    expect(screen.getByLabelText(authTexts.fields.password)).toHaveValue('');
  });

  it('un 400 también muestra el mensaje genérico', async () => {
    setup({
      override: {
        login: () => errorResponse(400, 'VALIDATION_ERROR', { details: [{ field: 'email', message: 'x' }] }),
      },
    });
    await submit(TEST_USER.email, TEST_SECRET);
    expect(await screen.findByText(authTexts.login.invalidCredentials)).toBeInTheDocument();
  });

  it.each([
    ['30', authTexts.errors.rateLimited(30)],
    ['90', authTexts.errors.rateLimited(90)],
    ['0', authTexts.errors.rateLimitedNoDelay],
  ])('un 429 con Retry-After %s muestra la espera (D-40)', async (retryAfter, message) => {
    setup({
      override: { login: () => errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': retryAfter } }) },
    });
    await submit(TEST_USER.email, TEST_SECRET);
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('el mensaje de espera expresa los minutos', () => {
    expect(authTexts.errors.rateLimited(90)).toContain('2 minutos');
    expect(authTexts.errors.rateLimited(1)).toContain('1 segundo ');
  });

  it('un error de red muestra el mensaje de conexión', async () => {
    const { HttpResponse } = await import('msw');
    setup({ override: { login: () => HttpResponse.error() } });
    await submit(TEST_USER.email, TEST_SECRET);
    expect(await screen.findByText(/No se ha podido conectar/u)).toBeInTheDocument();
  });

  it('valida en el cliente sin llamar al backend', async () => {
    const { backend } = setup();
    await userEvent.click(screen.getByRole('button', { name: authTexts.login.submit }));
    expect(await screen.findByText(authTexts.validation.emailRequired)).toBeInTheDocument();
    expect(screen.getByText(authTexts.validation.passwordRequired)).toBeInTheDocument();
    expect(screen.getByLabelText(authTexts.fields.email)).toHaveAttribute('aria-invalid', 'true');
    expect(backend.state.calls.login).toBe(0);
  });
});
