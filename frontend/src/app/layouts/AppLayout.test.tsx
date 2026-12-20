// Indicador de invitaciones pendientes en `AppLayout` (plan-frontend F6, tarea 6): `meta.total` de
// `GET /invitations` junto a «Invitaciones». Con 0, o si la consulta falla, no hay número.
import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import type { ProjectsDependencies } from '@/modules/projects';
import { createTestAuth, createTestProjects, TestProviders } from '@/app/testing/TestProviders';
import { AppError } from '@/shared/domain';
import { sharedTexts } from '@/shared/ui/texts';

import { AppLayout } from './AppLayout';

type ListMyInvitations = ProjectsDependencies['repository']['listMyInvitations'];

function renderLayout(listMyInvitations: ListMyInvitations) {
  const projects = createTestProjects({ listMyInvitations });
  const router = createMemoryRouter(
    [{ path: '/', element: <AppLayout />, children: [{ index: true, element: <p>Contenido</p> }] }],
    { initialEntries: ['/'] },
  );
  render(
    <TestProviders auth={createTestAuth({ hasSession: true }).deps} projects={projects}>
      <RouterProvider router={router} />
    </TestProviders>,
  );
}

const page = (total: number) =>
  vi.fn<ListMyInvitations>(() => Promise.resolve({ data: [], meta: { page: 1, pageSize: 100, total } }));

const invitationsLink = () =>
  screen.getByRole('link', { name: new RegExp(`^${sharedTexts.navigation.invitations}`, 'u') });

describe('AppLayout: indicador de invitaciones', () => {
  it('con N invitaciones muestra el número y lo anuncia en el nombre del enlace', async () => {
    const list = page(3);
    renderLayout(list);

    await waitFor(() =>
      expect(invitationsLink()).toHaveAccessibleName(
        `${sharedTexts.navigation.invitations}, ${sharedTexts.navigation.pendingInvitations(3)}`,
      ),
    );
    expect(invitationsLink()).toHaveTextContent('3');
    // Pide la primera página con pageSize=100: la misma consulta que `/invitations`.
    expect(list).toHaveBeenCalledWith({ page: 1, pageSize: 100 });
  });

  it('con 0 invitaciones no muestra número', async () => {
    const list = page(0);
    renderLayout(list);

    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(await screen.findByText('Contenido')).toBeInTheDocument();
    expect(invitationsLink()).toHaveAccessibleName(sharedTexts.navigation.invitations);
    expect(invitationsLink()).toHaveTextContent(new RegExp(`^${sharedTexts.navigation.invitations}$`, 'u'));
  });

  it('si la consulta falla no muestra número ni error en la navegación', async () => {
    const list = vi.fn<ListMyInvitations>(() =>
      Promise.reject(new AppError({ kind: 'server', status: 500, message: 'fallo' })),
    );
    renderLayout(list);

    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(invitationsLink()).toHaveAccessibleName(sharedTexts.navigation.invitations);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('el singular usa «invitación pendiente»', () => {
    expect(sharedTexts.navigation.pendingInvitations(1)).toBe('1 invitación pendiente');
    expect(sharedTexts.navigation.pendingInvitations(2)).toBe('2 invitaciones pendientes');
  });
});
