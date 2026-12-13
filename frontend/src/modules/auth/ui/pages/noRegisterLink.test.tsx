// Sin registro público (SEC-003): ninguna pantalla del módulo enlaza a `/register`.
import { screen } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { renderAuthRoutes } from '../../infrastructure/__mocks__/authHarness';
import { createAuthServer, TEST_USER, VALID_LINK_TOKEN } from '../../infrastructure/__mocks__/authServer';
import { authTexts } from '../texts';

import { AccountPage } from './AccountPage';
import { LoginPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';
import { ResetPasswordPage } from './ResetPasswordPage';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const routes = [
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },
  { path: '/account', element: <AccountPage /> },
];

function registerLinks(): Element[] {
  return [...document.querySelectorAll('a[href]')].filter((a) => /register/iu.test(a.getAttribute('href') ?? ''));
}

describe('sin enlace a /register', () => {
  it.each([
    ['/login', authTexts.login.title],
    ['/register', authTexts.invalidLink.title],
    [`/register#token=${VALID_LINK_TOKEN}`, authTexts.fields.name],
    ['/reset-password', authTexts.invalidLink.title],
    [`/reset-password#token=${VALID_LINK_TOKEN}`, authTexts.fields.newPassword],
    ['/account', TEST_USER.email],
  ])('%s', async (path, ready) => {
    server.use(...createAuthServer({ accessValid: true }).handlers);
    renderAuthRoutes(routes, path, { hasSession: path === '/account' });
    expect((await screen.findAllByText(ready)).length).toBeGreaterThan(0);
    expect(registerLinks()).toEqual([]);
  });
});
