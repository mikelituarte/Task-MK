// Abandonar un proyecto desde el resumen (plan-frontend F6, tareas 5 y 6): los dos roles, también en
// un archivado (tabla de §7.3), con confirmación; 422 `LAST_OWNER` como mensaje.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AuthProvider, createAuthDependencies } from '@/modules/auth';
import { Toaster } from '@/shared/ui/sonner';

import { projectKeys } from '../../application';
import { renderProjectsRoutes, type WithAuth } from '../../infrastructure/__mocks__/projectsHarness';
import {
  createProjectsServer,
  makeProject,
  MEMBER,
  OTHER_OWNER,
  OWNER,
  PROJECT_ID,
} from '../../infrastructure/__mocks__/projectsServer';
import { projectsTexts } from '../texts';

import { ProjectOverviewPage } from './ProjectOverviewPage';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const withAuth: WithAuth = (client, children) => (
  <AuthProvider value={createAuthDependencies(client)}>{children}</AuthProvider>
);

const routes = [
  { path: '/projects', element: <h1>Listado</h1> },
  { path: '/projects/:projectId', element: <ProjectOverviewPage /> },
];

function renderOverview(initial: Parameters<typeof createProjectsServer>[0] = {}) {
  const backend = createProjectsServer(initial);
  server.use(...backend.handlers);
  const rendered = renderProjectsRoutes(routes, `/projects/${PROJECT_ID}`, { withAuth, extra: <Toaster /> });
  return { ...rendered, backend };
}

const t = projectsTexts.leave;
const leaveButton = () => screen.findByRole('button', { name: t.submit });

async function confirmLeave(button: string = t.confirm) {
  await userEvent.click(await leaveButton());
  const dialog = await screen.findByRole('alertdialog', { name: t.confirmTitle });
  await userEvent.click(within(dialog).getByRole('button', { name: button }));
}

const twoOwners = (archived = false) =>
  makeProject({
    archived,
    members: [
      { user: OWNER, role: 'owner' },
      { user: OTHER_OWNER, role: 'owner' },
      { user: MEMBER, role: 'member' },
    ],
  });

describe('abandonar desde el resumen', () => {
  it('un member abandona tras confirmar: va al listado y el proyecto sale de la caché', async () => {
    const { backend, queryClient, router } = renderOverview({ actor: MEMBER });
    expect(await leaveButton()).toBeInTheDocument();
    expect(screen.getByText(t.description)).toBeInTheDocument();

    await confirmLeave();

    expect(await screen.findByText(t.success)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Listado' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/projects');
    expect(queryClient.getQueryData(projectKeys.detail(PROJECT_ID))).toBeUndefined();
    expect(backend.state.calls.leave).toBe(1);
    // No se vuelve a pedir el proyecto abandonado (daría 404).
    await waitFor(() => expect(backend.state.calls.get).toBe(1));
  });

  it('cancelar la confirmación no abandona', async () => {
    const { backend } = renderOverview({ actor: MEMBER });
    await confirmLeave(t.cancel);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(backend.state.calls.leave).toBe(0);
  });

  it('un owner con otro owner puede abandonar', async () => {
    const { router } = renderOverview({ projects: [twoOwners()] });
    expect(await screen.findByText(t.ownerDescription)).toBeInTheDocument();
    await confirmLeave();
    await waitFor(() => expect(router.state.location.pathname).toBe('/projects'));
  });

  it('el último owner recibe 422 LAST_OWNER como mensaje y se queda en el proyecto', async () => {
    const { router } = renderOverview();
    await confirmLeave();
    expect(await screen.findByText(projectsTexts.errors.lastOwner)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/projects/${PROJECT_ID}`);
    expect(screen.getByRole('heading', { level: 1, name: 'Web corporativa' })).toBeInTheDocument();
  });

  it('en un archivado se puede abandonar (tabla de §7.3)', async () => {
    const { backend, router } = renderOverview({ actor: MEMBER, projects: [twoOwners(true)] });
    expect(await screen.findByRole('note')).toHaveTextContent(projectsTexts.archivedNotice.title);
    await confirmLeave();
    await waitFor(() => expect(router.state.location.pathname).toBe('/projects'));
    expect(backend.state.calls.leave).toBe(1);
  });
});
