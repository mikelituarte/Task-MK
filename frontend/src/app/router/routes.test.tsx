import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { SessionStatusProvider, type SessionStatus } from '@/app/providers/sessionStatus';
import { sharedTexts } from '@/shared/ui/texts';

import { appRoutes } from './routes';

function renderAt(path: string, status: SessionStatus) {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    <SessionStatusProvider status={status}>
      <RouterProvider router={router} />
    </SessionStatusProvider>,
  );
  return router;
}

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });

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
    ['/projects/p1', 'Resumen del proyecto'],
    ['/projects/p1/tasks', 'Tareas'],
    ['/projects/p1/settings', 'Ajustes del proyecto'],
  ])('%s es protegida y resuelve con sesión', async (path, title) => {
    const router = renderAt(path, 'authenticated');
    expect(await heading(title)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(path);
    expect(screen.getByRole('navigation', { name: sharedTexts.navigation.main })).toBeInTheDocument();
  });

  it('el detalle de una tarea se abre en un panel lateral sobre la lista', async () => {
    renderAt('/projects/p1/tasks/t1', 'authenticated');
    expect(await screen.findByRole('dialog', { name: 'Detalle de la tarea' })).toBeInTheDocument();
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
    const router = renderAt('/projects/p1/tasks', 'anonymous');
    expect(await heading('Iniciar sesión')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.state).toEqual({ from: '/projects/p1/tasks' });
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

  it('sin status explícito, el estado sale de hasSession', async () => {
    const router = createMemoryRouter(appRoutes, { initialEntries: ['/projects'] });
    render(
      <SessionStatusProvider>
        <RouterProvider router={router} />
      </SessionStatusProvider>,
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });
});
