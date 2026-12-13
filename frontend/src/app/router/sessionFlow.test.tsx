// Flujo de fin de sesión con los providers reales (plan-frontend F4, tarea 6; D-07; SEC-001):
// cliente HTTP real, módulo auth real y backend falso con MSW.
import { screen, render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter } from 'react-router-dom';

import { AppProviders } from '@/app/providers/AppProviders';
import { createHttpClient, useSessionStore } from '@/shared/infrastructure/http';
import { createQueryClient } from '@/shared/infrastructure/query';
import { useThemeStore } from '@/shared/ui/theme/themeStore';
import { sharedTexts } from '@/shared/ui/texts';

import { appRoutes } from './routes';

const API = '*/api/v1';
const USER = { id: '0123456789abcdef01234567', email: 'ana@example.com', name: 'Ana' };
const calls = { csrf: 0, me: 0, refresh: 0, logout: 0 };

const errorBody = (code: string) => ({
  error: { code, message: code, details: [], requestId: '00000000-0000-4000-8000-000000000003' },
});

const server = setupServer(
  http.get(`${API}/auth/csrf`, () => {
    calls.csrf += 1;
    return HttpResponse.json({ csrfToken: `csrf-${calls.csrf}` });
  }),
  http.get(`${API}/auth/me`, () => {
    calls.me += 1;
    return HttpResponse.json(USER);
  }),
  http.post(`${API}/auth/refresh`, () => {
    calls.refresh += 1;
    return HttpResponse.json(errorBody('UNAUTHENTICATED'), { status: 401 });
  }),
  http.post(`${API}/auth/logout`, () => {
    calls.logout += 1;
    return HttpResponse.error();
  }),
);

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
beforeEach(() => {
  Object.assign(calls, { csrf: 0, me: 0, refresh: 0, logout: 0 });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});

function renderApp(path: string, hasSession: boolean) {
  useSessionStore.setState({ hasSession });
  const httpClient = createHttpClient({ locks: null });
  const queryClient = createQueryClient();
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(<AppProviders router={router} queryClient={queryClient} httpClient={httpClient} />);
  return { router, queryClient };
}

describe('AppProviders: fin de sesión', () => {
  it('un logout con la petición fallida deja la caché y los stores limpios, conserva el tema y lleva a /login', async () => {
    useThemeStore.setState({ theme: 'dark' });
    const { router, queryClient } = renderApp('/projects', true);
    const logout = await screen.findByRole('button', { name: sharedTexts.navigation.logout });
    queryClient.setQueryData(['projects', 'list'], ['p1']);

    await userEvent.click(logout);

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(calls.logout).toBe(1);
    expect(useSessionStore.getState().hasSession).toBe(false);
    // Sin datos de la sesión anterior (el observador de ['auth','me'] puede recrear su entrada vacía).
    expect(queryClient.getQueryData(['projects', 'list'])).toBeUndefined();
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .every((query) => query.state.data === undefined),
    ).toBe(true);
    expect(useThemeStore.getState().theme).toBe('dark');
    expect(await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeInTheDocument();
    useThemeStore.setState({ theme: 'system' });
  });

  it('una visita anónima no llama a /auth/me ni a /auth/refresh', async () => {
    const { router } = renderApp('/projects', false);
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(calls.me).toBe(0);
    expect(calls.refresh).toBe(0);
  });

  it('un hasSession antiguo que acaba en 401 no saca de un enlace con token', async () => {
    server.use(
      http.get(`${API}/auth/me`, () => {
        calls.me += 1;
        return HttpResponse.json(errorBody('UNAUTHENTICATED'), { status: 401 });
      }),
    );
    const { router } = renderApp('/reset-password#token=abc', true);

    expect(await screen.findByLabelText('Contraseña nueva')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/reset-password');
    expect(router.state.location.hash).toBe('');
    expect(calls.refresh).toBe(1);
    expect(useSessionStore.getState().hasSession).toBe(false);
  });

  it('con sesión, un enlace con token redirige y el fragmento desaparece', async () => {
    const { router } = renderApp('/register#token=abc', true);
    await waitFor(() => expect(router.state.location.pathname).toBe('/projects'));
    expect(router.state.location.hash).toBe('');
  });
});
