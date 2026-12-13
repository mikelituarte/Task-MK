// Recuperación de contraseña (plan-frontend F4, tarea 5; D-21, D-38).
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
  VALID_LINK_TOKEN,
} from '../../infrastructure/__mocks__/authServer';
import { authTexts } from '../texts';

import { ResetPasswordPage } from './ResetPasswordPage';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup(path: string, initial: Parameters<typeof createAuthServer>[0] = {}) {
  const backend = createAuthServer(initial);
  server.use(...backend.handlers);
  const rendered = renderAuthRoutes(
    [
      { path: '/reset-password', element: <ResetPasswordPage /> },
      { path: '/login', element: <h1>Login</h1> },
    ],
    path,
    { extra: <Toaster /> },
  );
  return { ...rendered, backend };
}

async function submit(secret: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(authTexts.fields.newPassword), secret);
  await user.click(screen.getByRole('button', { name: authTexts.resetPassword.submit }));
}

const withToken = `/reset-password#token=${VALID_LINK_TOKEN}`;

describe('ResetPasswordPage', () => {
  it('quita el token de la URL, lo envía en el cuerpo y lleva a /login sin crear sesión', async () => {
    const { backend, router } = setup(withToken);
    await waitFor(() => expect(router.state.location.hash).toBe(''));

    await submit(TEST_NEW_SECRET);

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(backend.state.requests.find((r) => r.route === 'reset')?.body).toEqual({
      token: VALID_LINK_TOKEN,
      password: TEST_NEW_SECRET,
    });
    expect(backend.state.requests.every((r) => !r.url.includes(VALID_LINK_TOKEN))).toBe(true);
    expect(currentHasSession()).toBe(false);
    expect(await screen.findByText(authTexts.resetPassword.success)).toBeInTheDocument();
  });

  it('sin token (o tras recargar) muestra el enlace no válido', async () => {
    setup('/reset-password');
    expect(await screen.findByText(authTexts.invalidLink.title)).toBeInTheDocument();
    expect(screen.queryByLabelText(authTexts.fields.newPassword)).not.toBeInTheDocument();
  });

  it('un 422 ACCOUNT_TOKEN_INVALID muestra el enlace no válido', async () => {
    setup('/reset-password#token=token-usado');
    await submit(TEST_NEW_SECRET);
    expect(await screen.findByText(authTexts.invalidLink.title)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('token-usado');
  });

  it('los details de un 400 se muestran en el campo', async () => {
    setup(withToken, {
      override: {
        reset: () =>
          errorResponse(400, 'VALIDATION_ERROR', {
            details: [{ field: 'password', message: 'La contraseña es demasiado común.' }],
          }),
      },
    });
    await submit(TEST_NEW_SECRET);
    expect(await screen.findByText('La contraseña es demasiado común.')).toBeInTheDocument();
  });

  it('un 429 muestra la espera', async () => {
    setup(withToken, {
      override: { reset: () => errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '42' } }) },
    });
    await submit(TEST_NEW_SECRET);
    expect(await screen.findByText(authTexts.errors.rateLimited(42))).toBeInTheDocument();
  });

  it.each([
    [129, authTexts.validation.newPasswordTooLong],
    [14, authTexts.validation.newPasswordTooShort],
  ])('valida %i caracteres en el cliente', async (length, message) => {
    const { backend } = setup(withToken);
    await submit('a'.repeat(length));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(backend.state.calls.reset).toBe(0);
  });
});
