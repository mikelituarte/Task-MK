// `/invitations` (plan-frontend F6, tarea 5; D-18): datos de cada invitación como texto, aceptar y
// rechazar con invalidación de caché, 422 con la invitación que sigue en la lista y 404 de una
// invitación cancelada o caducada.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { Toaster } from '@/shared/ui/sonner';

import { INVITATIONS_PAGE_SIZE, invitationKeys, projectKeys, PROJECTS_PAGE_SIZE } from '../../application';
import { renderProjectsRoutes, stubPointerApis } from '../../infrastructure/__mocks__/projectsHarness';
import {
  ARCHIVED_ID,
  createProjectsServer,
  INVITEE,
  makeInvitation,
  makeProject,
  OWNER,
  PROJECT_ID,
} from '../../infrastructure/__mocks__/projectsServer';
import { projectsTexts } from '../texts';

import { InvitationsPage } from './InvitationsPage';

const server = setupServer();

beforeAll(() => {
  stubPointerApis();
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const routes = [
  { path: '/invitations', element: <InvitationsPage /> },
  { path: '/projects/:projectId', element: <h1>Proyecto abierto</h1> },
];

const SECOND_ID = '1111111111111111111111bb';

function renderInvitations(initial: Parameters<typeof createProjectsServer>[0] = {}, entry = '/invitations') {
  const backend = createProjectsServer({ actor: INVITEE, invitations: [makeInvitation()], ...initial });
  server.use(...backend.handlers);
  const rendered = renderProjectsRoutes(routes, entry, { extra: <Toaster /> });
  return { ...rendered, backend };
}

const t = projectsTexts.myInvitations;
const list = () => screen.findByRole('list', { name: t.listLabel });
const acceptButton = (scope: HTMLElement) => within(scope).getByRole('button', { name: t.accept });
const declineButton = (scope: HTMLElement) => within(scope).getByRole('button', { name: t.decline });

describe('InvitationsPage', () => {
  it('muestra projectName, invitedByName, rol y caducidad, sin emails', async () => {
    renderInvitations();
    const items = within(await list()).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    const item = items[0] as HTMLElement;
    expect(within(item).getByText('Web corporativa')).toBeInTheDocument();
    expect(within(item).getByText(OWNER.name)).toBeInTheDocument();
    expect(within(item).getByText(projectsTexts.roles.member)).toBeInTheDocument();
    expect(within(item).getByText(/2026/u)).toBeInTheDocument();
    expect(item.textContent).not.toContain('@');
  });

  it('sin invitaciones muestra el estado vacío', async () => {
    renderInvitations({ invitations: [] });
    expect(await screen.findByText(t.emptyTitle)).toBeInTheDocument();
  });

  it('los nombres se muestran como texto inerte', async () => {
    const hostile = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
    renderInvitations({ projects: [makeProject({ name: hostile })] });
    const item = within(await list()).getByRole('listitem');
    expect(within(item).getByText(hostile)).toBeInTheDocument();
    expect(item.querySelector('img, script')).toBeNull();
  });

  it('aceptar envía la petición, invalida proyectos e invitaciones y ofrece abrir el proyecto', async () => {
    const { backend, queryClient, router } = renderInvitations();
    queryClient.setQueryData(projectKeys.list(1, PROJECTS_PAGE_SIZE), {
      data: [],
      meta: { page: 1, pageSize: 20, total: 0 },
    });
    const item = within(await list()).getByRole('listitem');

    await userEvent.click(acceptButton(item));

    expect(await screen.findByText(t.accepted)).toBeInTheDocument();
    expect(await screen.findByText(t.emptyTitle)).toBeInTheDocument();
    expect(backend.state.calls.myInvitations).toBe(2);
    expect(queryClient.getQueryState(projectKeys.list(1, PROJECTS_PAGE_SIZE))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryData(projectKeys.detail(PROJECT_ID))).toMatchObject({ id: PROJECT_ID });
    expect(router.state.location.pathname).toBe('/invitations');

    await userEvent.click(screen.getByRole('button', { name: t.open }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/projects/${PROJECT_ID}`));
  });

  it.each([
    ['PROJECT_ARCHIVED', { projects: [makeProject({ archived: true })] }, t.archived],
    ['QUOTA_EXCEEDED', { memberQuotaReached: true }, t.quotaExceeded],
  ] as [string, Parameters<typeof createProjectsServer>[0], string][])(
    'un 422 %s al aceptar se muestra junto a la invitación, que sigue en la lista',
    async (_code, initial, message) => {
      const { backend } = renderInvitations(initial);
      const item = within(await list()).getByRole('listitem');

      await userEvent.click(acceptButton(item));

      expect(await within(item).findByRole('alert')).toHaveTextContent(message);
      expect(within(await list()).getAllByRole('listitem')).toHaveLength(1);
      expect(backend.state.invitations[0]?.status).toBe('pending');
      expect(acceptButton(item)).toBeEnabled();
    },
  );

  it('un 404 INVITATION_NOT_FOUND (cancelada mientras se veía) avisa y la quita de la lista', async () => {
    const { backend } = renderInvitations();
    const item = within(await list()).getByRole('listitem');
    (backend.state.invitations[0] as { status: string }).status = 'cancelled';

    await userEvent.click(acceptButton(item));

    expect(await screen.findByText(t.gone)).toBeInTheDocument();
    expect(await screen.findByText(t.emptyTitle)).toBeInTheDocument();
  });

  it('rechazar pide confirmación; tras confirmar, invalida mis invitaciones y no los proyectos', async () => {
    const { backend, queryClient } = renderInvitations();
    queryClient.setQueryData(projectKeys.list(1, PROJECTS_PAGE_SIZE), {
      data: [],
      meta: { page: 1, pageSize: 20, total: 0 },
    });
    const item = within(await list()).getByRole('listitem');

    await userEvent.click(declineButton(item));
    let dialog = await screen.findByRole('alertdialog', { name: t.declineConfirmTitle });
    await userEvent.click(within(dialog).getByRole('button', { name: t.cancel }));
    expect(backend.state.calls.decline).toBe(0);

    await userEvent.click(declineButton(item));
    dialog = await screen.findByRole('alertdialog', { name: t.declineConfirmTitle });
    await userEvent.click(within(dialog).getByRole('button', { name: t.declineConfirm }));

    expect(await screen.findByText(t.declined)).toBeInTheDocument();
    expect(await screen.findByText(t.emptyTitle)).toBeInTheDocument();
    expect(backend.state.invitations[0]?.status).toBe('declined');
    expect(queryClient.getQueryState(projectKeys.list(1, PROJECTS_PAGE_SIZE))?.isInvalidated).toBe(false);
    expect(queryClient.getQueryData(invitationKeys.minePage(1, INVITATIONS_PAGE_SIZE))).toMatchObject({
      meta: { total: 0 },
    });
  });

  it('rechazar en un archivado está permitido (tabla de §7.3)', async () => {
    const { backend } = renderInvitations({ projects: [makeProject({ archived: true })] });
    const item = within(await list()).getByRole('listitem');
    await userEvent.click(declineButton(item));
    const dialog = await screen.findByRole('alertdialog', { name: t.declineConfirmTitle });
    await userEvent.click(within(dialog).getByRole('button', { name: t.declineConfirm }));
    expect(await screen.findByText(t.declined)).toBeInTheDocument();
    expect(backend.state.calls.decline).toBe(1);
  });

  it('pide pageSize=100 y lleva una página fuera de rango a la última', async () => {
    const { backend, router } = renderInvitations(
      {
        projects: [makeProject(), makeProject({ id: ARCHIVED_ID, name: 'Otro' })],
        invitations: [makeInvitation(), makeInvitation({ id: SECOND_ID, projectId: ARCHIVED_ID })],
      },
      '/invitations?page=7',
    );
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(await within(await list()).findAllByRole('listitem')).toHaveLength(2);
    const url = new URL(backend.state.requests.find((request) => request.route === 'myInvitations')?.url ?? '');
    expect(url.searchParams.get('pageSize')).toBe('100');
  });
});
