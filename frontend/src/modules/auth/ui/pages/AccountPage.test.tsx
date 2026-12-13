// Cuenta (plan-frontend F4, tarea 7): cambio de contraseña, cerrar sesiones y baja (pendiente de H8).
import { screen, waitFor, within } from '@testing-library/react';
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

import { AccountPage } from './AccountPage';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const texts = authTexts.account;

async function setup(initial: Parameters<typeof createAuthServer>[0] = {}) {
  const backend = createAuthServer({ accessValid: true, ...initial });
  server.use(...backend.handlers);
  const rendered = renderAuthRoutes([{ path: '/account', element: <AccountPage /> }], '/account', {
    hasSession: true,
    extra: <Toaster />,
  });
  expect(await screen.findByText(TEST_USER.email)).toBeInTheDocument();
  return { ...rendered, backend, user: userEvent.setup() };
}

const form = (name: string) => screen.getByRole('form', { name });
const hasSession = () => currentHasSession();

describe('AccountPage: cambio de contraseña', () => {
  async function change(user: ReturnType<typeof userEvent.setup>, current: string, next: string) {
    const scope = within(form(texts.changePassword.title));
    await user.type(scope.getByLabelText(authTexts.fields.currentPassword), current);
    await user.type(scope.getByLabelText(authTexts.fields.newPassword), next);
    await user.click(scope.getByRole('button', { name: texts.changePassword.submit }));
  }

  it('cambia la contraseña, limpia el formulario y la sesión continúa', async () => {
    const { backend, sessionEnded, user } = await setup();
    await change(user, TEST_SECRET, TEST_NEW_SECRET);

    expect(await screen.findByText(texts.changePassword.success)).toBeInTheDocument();
    expect(backend.state.requests.find((r) => r.route === 'changePassword')?.body).toEqual({
      currentPassword: TEST_SECRET,
      newPassword: TEST_NEW_SECRET,
    });
    expect(within(form(texts.changePassword.title)).getByLabelText(authTexts.fields.currentPassword)).toHaveValue('');
    expect(hasSession()).toBe(true);
    expect(sessionEnded).not.toHaveBeenCalled();
  });

  it('INVALID_CURRENT_PASSWORD se muestra en el campo de la contraseña actual', async () => {
    const { user } = await setup();
    await change(user, 'contraseña-equivocada', TEST_NEW_SECRET);

    const field = within(form(texts.changePassword.title)).getByLabelText(authTexts.fields.currentPassword);
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(field).toHaveAccessibleDescription(authTexts.errors.invalidCurrentPassword);
    expect(hasSession()).toBe(true);
  });

  it('los details de un 400 van al campo de la contraseña nueva', async () => {
    const { user } = await setup({
      override: {
        changePassword: () =>
          errorResponse(400, 'VALIDATION_ERROR', {
            details: [{ field: 'newPassword', message: 'La contraseña no puede coincidir con el email.' }],
          }),
      },
    });
    await change(user, TEST_SECRET, TEST_NEW_SECRET);
    const field = within(form(texts.changePassword.title)).getByLabelText(authTexts.fields.newPassword);
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText('La contraseña no puede coincidir con el email.')).toBeInTheDocument();
  });

  it('un error del servidor se muestra como aviso', async () => {
    const { user } = await setup({ override: { changePassword: () => errorResponse(500, 'INTERNAL_ERROR') } });
    await change(user, TEST_SECRET, TEST_NEW_SECRET);
    expect(await screen.findByText('Mensaje del backend (INTERNAL_ERROR)')).toBeInTheDocument();
  });
});

describe('AccountPage: cerrar todas las sesiones', () => {
  it('pide confirmación y después ejecuta el flujo de logout', async () => {
    const { backend, sessionEnded, user } = await setup();

    await user.click(screen.getByRole('button', { name: texts.revokeAll.submit }));
    const dialog = await screen.findByRole('alertdialog', { name: texts.revokeAll.confirmTitle });
    expect(backend.state.calls.revokeAll).toBe(0);
    await user.click(within(dialog).getByRole('button', { name: texts.revokeAll.confirm }));

    await waitFor(() => expect(hasSession()).toBe(false));
    expect(backend.state.calls.revokeAll).toBe(1);
    expect(sessionEnded).toHaveBeenCalledTimes(1);
  });

  it('cancelar no hace nada', async () => {
    const { backend, user } = await setup();
    await user.click(screen.getByRole('button', { name: texts.revokeAll.submit }));
    await user.click(await screen.findByRole('button', { name: texts.cancel }));
    expect(backend.state.calls.revokeAll).toBe(0);
    expect(hasSession()).toBe(true);
  });
});

describe('AccountPage: baja de cuenta (contrato pendiente de H8)', () => {
  async function requestDeletion(user: ReturnType<typeof userEvent.setup>, current: string) {
    const scope = within(form(texts.deleteAccount.title));
    await user.type(scope.getByLabelText(authTexts.fields.currentPassword), current);
    await user.click(scope.getByRole('button', { name: texts.deleteAccount.submit }));
    return screen.findByRole('alertdialog', { name: texts.deleteAccount.confirmTitle });
  }

  it('exige confirmación; al confirmar envía DELETE con { currentPassword } y termina la sesión', async () => {
    const { backend, sessionEnded, user } = await setup();

    const dialog = await requestDeletion(user, TEST_SECRET);
    expect(backend.state.calls.deleteMe).toBe(0);
    await user.click(within(dialog).getByRole('button', { name: texts.deleteAccount.confirm }));

    await waitFor(() => expect(hasSession()).toBe(false));
    const request = backend.state.requests.find((r) => r.route === 'deleteMe');
    expect(request?.method).toBe('DELETE');
    expect(request?.body).toEqual({ currentPassword: TEST_SECRET });
    expect(sessionEnded).toHaveBeenCalledTimes(1);
  });

  it('cancelar no envía nada', async () => {
    const { backend, user } = await setup();
    const dialog = await requestDeletion(user, TEST_SECRET);
    await user.click(within(dialog).getByRole('button', { name: texts.cancel }));
    expect(backend.state.calls.deleteMe).toBe(0);
  });

  it('sin contraseña actual no abre el diálogo', async () => {
    const { user } = await setup();
    await user.click(within(form(texts.deleteAccount.title)).getByRole('button', { name: texts.deleteAccount.submit }));
    expect(await screen.findAllByText(authTexts.validation.passwordRequired)).not.toHaveLength(0);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('INVALID_CURRENT_PASSWORD se muestra en el campo y la sesión sigue', async () => {
    const { user } = await setup();
    const dialog = await requestDeletion(user, 'contraseña-equivocada');
    await user.click(within(dialog).getByRole('button', { name: texts.deleteAccount.confirm }));

    const field = within(form(texts.deleteAccount.title)).getByLabelText(authTexts.fields.currentPassword);
    await waitFor(() => expect(field).toHaveAccessibleDescription(authTexts.errors.invalidCurrentPassword));
    expect(hasSession()).toBe(true);
  });

  it('LAST_OWNER indica transferir el proyecto y la sesión sigue', async () => {
    const { user } = await setup({ override: { deleteMe: () => errorResponse(422, 'LAST_OWNER') } });
    const dialog = await requestDeletion(user, TEST_SECRET);
    await user.click(within(dialog).getByRole('button', { name: texts.deleteAccount.confirm }));

    expect(await screen.findByText(authTexts.errors.lastOwner)).toBeInTheDocument();
    expect(hasSession()).toBe(true);
  });
});
