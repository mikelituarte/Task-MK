import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { SessionStatusProvider, type SessionStatus } from '@/app/providers/sessionStatus';
import { createTestAuth, TEST_PROJECT, TEST_USER, TestProviders } from '@/app/testing/TestProviders';
import { sharedTexts } from '@/shared/ui/texts';

import { appRoutes } from './routes';

function renderAt(path: string, status: SessionStatus) {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    // Con sesión, el usuario de prueba es `owner` de TEST_PROJECT (los ajustes lo exigen).
    <TestProviders auth={createTestAuth({ hasSession: status === 'authenticated' }).deps}>
      <SessionStatusProvider status={status}>
        <RouterProvider router={router} />
      </SessionStatusProvider>
    </TestProviders>,
  );
  return router;
}

// Margen para la carga diferida de los chunks de cada módulo cuando la suite completa va cargada.
const heading = (name: string) => screen.findByRole('heading', { level: 1, name }, { timeout: 5000 });

describe('rutas (tabla de F3)', () => {
  it.each([
    ['/login', 'Iniciar sesión'],
    ['/register', 'Crear cuenta'],
    ['/reset-password', 'Nueva contraseña'],
  ])('%s es pública y resuelve sin sesión', async (path, title) => {
    const router = renderAt(path, 'anonymous');
    expect(await heading(title)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(path);
  });

  it.each([
    ['/account', 'Cuenta'],
    ['/invitations', 'Invitaciones'],
    ['/projects', 'Proyectos'],
    [`/projects/${TEST_PROJECT.id}`, TEST_PROJECT.name],
    [`/projects/${TEST_PROJECT.id}/tasks`, 'Tareas'],
    [`/projects/${TEST_PROJECT.id}/settings`, 'Ajustes del proyecto'],
  ])('%s es protegida y resuelve con sesión', async (path, title) => {
    const router = renderAt(path, 'authenticated');
    expect(await heading(title)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(path);
    expect(screen.getByRole('navigation', { name: sharedTexts.navigation.main })).toBeInTheDocument();
  });

  // `t1` no es un ID válido: el panel muestra «no encontrado» sin pedirlo (SEC-015).
  it('el detalle de una tarea se abre en un panel lateral sobre la lista', async () => {
    renderAt(`/projects/${TEST_PROJECT.id}/tasks/t1`, 'authenticated');
    expect(await screen.findByRole('dialog', { name: 'Tarea no encontrada' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Tareas', hidden: true })).toBeInTheDocument();
  });

  it('una ruta desconocida muestra la página 404', async () => {
    renderAt('/no-existe', 'authenticated');
    expect(await heading(sharedTexts.pages.notFoundTitle)).toBeInTheDocument();
  });

  it('en desarrollo, /dev/ui muestra la página de componentes sin sesión', async () => {
    const router = renderAt('/dev/ui', 'anonymous');
    expect(await heading('Componentes de la interfaz')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/dev/ui');
  });

  it('la raíz lleva a /projects', async () => {
    const router = renderAt('/', 'authenticated');
    expect(await heading('Proyectos')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/projects');
  });
});

describe('guards', () => {
  it('ProtectedRoute muestra un loader mientras se resuelve la sesión', () => {
    const router = renderAt('/projects', 'loading');
    expect(screen.getByRole('status')).toHaveTextContent(sharedTexts.states.loading);
    expect(router.state.location.pathname).toBe('/projects');
    expect(screen.queryByRole('navigation', { name: sharedTexts.navigation.main })).not.toBeInTheDocument();
  });

  it('ProtectedRoute redirige a /login sin sesión y recuerda el destino', async () => {
    const router = renderAt(`/projects/${TEST_PROJECT.id}/tasks`, 'anonymous');
    expect(await heading('Iniciar sesión')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.state).toEqual({ from: `/projects/${TEST_PROJECT.id}/tasks` });
  });

  it.each(['/login', '/register', '/reset-password'])(
    'PublicOnlyRoute redirige %s a /projects con sesión',
    async (path) => {
      const router = renderAt(path, 'authenticated');
      expect(await heading('Proyectos')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/projects');
    },
  );

  it('PublicOnlyRoute muestra un loader mientras se resuelve la sesión', () => {
    renderAt('/login', 'loading');
    expect(screen.getByRole('status')).toHaveTextContent(sharedTexts.states.loading);
  });

  it('PublicOnlyRoute vuelve al destino que recordó ProtectedRoute', async () => {
    const router = createMemoryRouter(appRoutes, {
      initialEntries: [{ pathname: '/login', state: { from: `/projects/${TEST_PROJECT.id}/settings` } }],
    });
    render(
      <TestProviders auth={createTestAuth({ hasSession: true }).deps}>
        <SessionStatusProvider status="authenticated">
          <RouterProvider router={router} />
        </SessionStatusProvider>
      </TestProviders>,
    );
    expect(await heading('Ajustes del proyecto')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/projects/${TEST_PROJECT.id}/settings`);
  });

  it.each(['//otro.example', '/\\otro.example', 'https://otro.example'])(
    'PublicOnlyRoute ignora un destino externo (%s)',
    async (from) => {
      const router = createMemoryRouter(appRoutes, { initialEntries: [{ pathname: '/login', state: { from } }] });
      render(
        <TestProviders>
          <SessionStatusProvider status="authenticated">
            <RouterProvider router={router} />
          </SessionStatusProvider>
        </TestProviders>,
      );
      expect(await heading('Proyectos')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/projects');
    },
  );
});

describe('estado de sesión del módulo auth', () => {
  function renderWithAuth(path: string, auth: ReturnType<typeof createTestAuth>) {
    const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
    render(
      <TestProviders auth={auth.deps}>
        <SessionStatusProvider>
          <RouterProvider router={router} />
        </SessionStatusProvider>
      </TestProviders>,
    );
    return router;
  }

  it('sin hasSession es anónimo sin pedir /auth/me', async () => {
    const getCurrentUser = vi.fn(() => Promise.resolve(TEST_USER));
    const router = renderWithAuth('/projects', createTestAuth({ repository: { getCurrentUser } }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(getCurrentUser).not.toHaveBeenCalled();
  });

  it('con hasSession, /auth/me correcto da acceso a las rutas protegidas', async () => {
    const router = renderWithAuth('/account', createTestAuth({ hasSession: true }));
    expect(await screen.findByText(TEST_USER.email)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/account');
  });

  it('el logout del layout termina la sesión y lleva a /login', async () => {
    const auth = createTestAuth({ hasSession: true });
    const router = renderWithAuth('/projects', auth);
    await userEvent.click(await screen.findByRole('button', { name: sharedTexts.navigation.logout }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });
});
