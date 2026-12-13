// Alta por invitación (plan-frontend F4, tarea 5; D-01, D-38).
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { Toaster } from '@/shared/ui/sonner';

import { renderAuthRoutes, currentHasSession } from '../../infrastructure/__mocks__/authHarness';
import {
  createAuthServer,
  errorResponse,
  TEST_SECRET,
  TEST_USER,
  VALID_LINK_TOKEN,
} from '../../infrastructure/__mocks__/authServer';
import { authTexts } from '../texts';

import { RegisterPage } from './RegisterPage';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup(path: string, initial: Parameters<typeof createAuthServer>[0] = {}) {
  const backend = createAuthServer(initial);
  server.use(...backend.handlers);
  const rendered = renderAuthRoutes(
    [
      { path: '/register', element: <RegisterPage /> },
      { path: '/login', element: <h1>Login</h1> },
    ],
    path,
    { extra: <Toaster /> },
  );
  return { ...rendered, backend };
}

const withToken = (token: string) => `/register#token=${token}`;

async function fillAndSubmit(name: string, secret: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText(authTexts.fields.name), name);
  await user.type(screen.getByLabelText(authTexts.fields.password), secret);
  await user.click(screen.getByRole('button', { name: authTexts.register.submit }));
}

describe('RegisterPage', () => {
  it('quita el token de la URL, muestra el email en solo lectura y envía el token en el cuerpo', async () => {
    const { backend, router } = setup(withToken(VALID_LINK_TOKEN));

    await waitFor(() => expect(router.state.location.hash).toBe(''));
    expect(router.state.location.pathname).toBe('/register');

    const email = await screen.findByLabelText(authTexts.fields.email);
    expect(email).toHaveValue(TEST_USER.email);
    expect(email).toHaveAttribute('readonly');

    await fillAndSubmit(TEST_USER.name, TEST_SECRET);

    await waitFor(() => expect(currentHasSession()).toBe(true));
    const register = backend.state.requests.find((r) => r.route === 'register');
    expect(register?.body).toEqual({ token: VALID_LINK_TOKEN, name: TEST_USER.name, password: TEST_SECRET });
    // Nunca en la URL ni en cabeceras.
    for (const request of backend.state.requests) {
      expect(request.url).not.toContain(VALID_LINK_TOKEN);
      expect(Object.values(request.headers).join(' ')).not.toContain(VALID_LINK_TOKEN);
    }
    expect(await screen.findByText(authTexts.register.success)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(VALID_LINK_TOKEN);
  });

  it('sin token muestra el enlace no válido y no llama al backend', async () => {
    const { backend } = setup('/register');
    expect(await screen.findByText(authTexts.invalidLink.title)).toBeInTheDocument();
    expect(backend.state.calls.preview).toBe(0);
  });

  it('al recargar tras la limpieza (URL sin fragmento) muestra el enlace no válido', async () => {
    const first = setup(withToken(VALID_LINK_TOKEN));
    await waitFor(() => expect(first.router.state.location.hash).toBe(''));
    expect(await screen.findByLabelText(authTexts.fields.email)).toHaveValue(TEST_USER.email);
    const reloadedUrl = first.router.state.location.pathname + first.router.state.location.search;
    first.router.dispose();
    cleanup();

    const second = setup(reloadedUrl);

    expect(await screen.findByText(authTexts.invalidLink.title)).toBeInTheDocument();
    expect(second.backend.state.calls.preview).toBe(0);
  });

  it('un 422 ACCOUNT_TOKEN_INVALID en la vista previa muestra el enlace no válido', async () => {
    const { router } = setup(withToken('token-caducado'));
    expect(await screen.findByText(authTexts.invalidLink.title)).toBeInTheDocument();
    expect(router.state.location.hash).toBe('');
    expect(document.body.textContent).not.toContain('token-caducado');
  });

  it('un 422 ACCOUNT_TOKEN_INVALID al crear la cuenta muestra el enlace no válido', async () => {
    setup(withToken(VALID_LINK_TOKEN), { override: { register: () => errorResponse(422, 'ACCOUNT_TOKEN_INVALID') } });
    await fillAndSubmit(TEST_USER.name, TEST_SECRET);
    expect(await screen.findByText(authTexts.invalidLink.title)).toBeInTheDocument();
  });

  it('un 409 EMAIL_ALREADY_REGISTERED invita a iniciar sesión', async () => {
    setup(withToken(VALID_LINK_TOKEN), {
      override: { register: () => errorResponse(409, 'EMAIL_ALREADY_REGISTERED') },
    });
    await fillAndSubmit(TEST_USER.name, TEST_SECRET);
    expect(await screen.findByText(authTexts.register.alreadyRegistered)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: authTexts.register.goToLogin })).toHaveAttribute('href', '/login');
  });

  it('los details de un 400 se muestran en sus campos', async () => {
    setup(withToken(VALID_LINK_TOKEN), {
      override: {
        register: () =>
          errorResponse(400, 'VALIDATION_ERROR', {
            details: [
              { field: 'password', message: 'La contraseña no puede coincidir con el nombre.' },
              { field: 'name', message: 'Nombre no válido.' },
            ],
          }),
      },
    });
    await fillAndSubmit(TEST_USER.name, TEST_SECRET);
    expect(await screen.findByText('La contraseña no puede coincidir con el nombre.')).toBeInTheDocument();
    expect(screen.getByText('Nombre no válido.')).toBeInTheDocument();
    expect(screen.getByLabelText(authTexts.fields.password)).toHaveAttribute('aria-invalid', 'true');
    expect(currentHasSession()).toBe(false);
  });

  it('un 429 en la vista previa muestra el error con opción de reintentar', async () => {
    setup(withToken(VALID_LINK_TOKEN), {
      override: { preview: () => errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '10' } }) },
    });
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });

  it('valida la contraseña nueva en el cliente (14 caracteres)', async () => {
    const { backend } = setup(withToken(VALID_LINK_TOKEN));
    await fillAndSubmit(TEST_USER.name, 'a'.repeat(14));
    expect(await screen.findByText(authTexts.validation.newPasswordTooShort)).toBeInTheDocument();
    expect(backend.state.calls.register).toBe(0);
  });
});
