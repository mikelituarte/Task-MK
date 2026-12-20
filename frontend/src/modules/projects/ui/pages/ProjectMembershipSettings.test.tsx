// Ajustes del proyecto en F6 (plan-frontend F6, tareas 2 a 4, 6 y 8): invitar con respuesta neutra
// (SEC-014), invitaciones pendientes, miembros, la tabla de archivados de §7.3 y los errores
// «desfasados». Con el adaptador real y el backend falso de MSW.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AuthProvider, createAuthDependencies } from '@/modules/auth';
import { Toaster } from '@/shared/ui/sonner';

import { renderProjectsRoutes, stubPointerApis, type WithAuth } from '../../infrastructure/__mocks__/projectsHarness';
import {
  createProjectsServer,
  errorResponse,
  INVITATION_ID,
  INVITEE,
  makeInvitation,
  makeProject,
  MEMBER,
  OTHER_OWNER,
  OWNER,
  PROJECT_ID,
} from '../../infrastructure/__mocks__/projectsServer';
import { projectsTexts } from '../texts';

import { ProjectOverviewPage } from './ProjectOverviewPage';
import { ProjectSettingsPage } from './ProjectSettingsPage';

const server = setupServer();

beforeAll(() => {
  stubPointerApis();
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const withAuth: WithAuth = (client, children) => (
  <AuthProvider value={createAuthDependencies(client)}>{children}</AuthProvider>
);

const routes = [
  { path: '/projects/:projectId', element: <ProjectOverviewPage /> },
  { path: '/projects/:projectId/settings', element: <ProjectSettingsPage /> },
];

function renderSettings(initial: Parameters<typeof createProjectsServer>[0] = {}) {
  const backend = createProjectsServer(initial);
  server.use(...backend.handlers);
  const rendered = renderProjectsRoutes(routes, `/projects/${PROJECT_ID}/settings`, { withAuth, extra: <Toaster /> });
  return { ...rendered, backend };
}

type Backend = ReturnType<typeof renderSettings>['backend'];

const t = projectsTexts;
const ownerView = () => screen.findByRole('heading', { level: 1, name: t.settings.title });
const requestsOf = (backend: Backend, route: string) =>
  backend.state.requests.filter((request) => request.route === route);
const inviteForm = () => screen.queryByRole('form', { name: t.invite.title });
const emailInput = () => screen.getByLabelText(t.invite.email);
const inviteButton = () => screen.getByRole('button', { name: t.invite.submit });
const roleSelect = (name: string) => screen.queryByRole('combobox', { name: t.members.roleOf(name) });
const removeButton = (name: string) => screen.queryByRole('button', { name: t.members.removeOf(name) });
const cancelButton = (email: string) => screen.queryByRole('button', { name: t.pendingInvitations.cancelOf(email) });
const invitationsTable = () => screen.findByRole('table', { name: t.pendingInvitations.caption });

const twoOwners = () =>
  makeProject({
    members: [
      { user: OWNER, role: 'owner' },
      { user: OTHER_OWNER, role: 'owner' },
      { user: MEMBER, role: 'member' },
    ],
  });

async function confirm(title: string, button: string) {
  const dialog = await screen.findByRole('alertdialog', { name: title });
  await userEvent.click(within(dialog).getByRole('button', { name: button }));
}

async function chooseRole(member: string, role: string) {
  await userEvent.click(roleSelect(member) as HTMLElement);
  await userEvent.click(await screen.findByRole('option', { name: role }));
}

describe('ajustes F6: owner y member', () => {
  it('un owner ve miembros con cambio de rol y quitar, invitar e invitaciones pendientes', async () => {
    renderSettings({ invitations: [makeInvitation()] });
    await ownerView();

    expect(roleSelect(MEMBER.name)).toBeInTheDocument();
    expect(roleSelect(OWNER.name)).toBeInTheDocument();
    expect(removeButton(MEMBER.name)).toBeInTheDocument();
    // En su propia fila no hay «Quitar»: se abandona desde el resumen.
    expect(removeButton(OWNER.name)).not.toBeInTheDocument();
    expect(inviteForm()).toBeInTheDocument();

    const table = await invitationsTable();
    expect(within(table).getByText(INVITEE.email)).toBeInTheDocument();
    expect(within(table).getByText(t.roles.member)).toBeInTheDocument();
    expect(cancelButton(INVITEE.email)).toBeInTheDocument();
  });

  it('un member no ve ninguna acción de F6 ni pide las invitaciones del proyecto', async () => {
    const { backend } = renderSettings({ actor: MEMBER, invitations: [makeInvitation()] });
    expect(await screen.findByRole('heading', { level: 1, name: t.forbidden.title })).toBeInTheDocument();
    expect(inviteForm()).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(removeButton(OWNER.name)).not.toBeInTheDocument();
    expect(screen.queryByText(INVITEE.email)).not.toBeInTheDocument();
    expect(backend.state.calls.projectInvitations).toBe(0);
  });
});

describe('ajustes F6: invitar', () => {
  // Estado visible tras invitar: mensaje, valores del formulario y errores.
  async function inviteAndSnapshot(email: string) {
    const { backend, view } = renderSettings();
    await ownerView();
    await userEvent.type(emailInput(), email);
    await userEvent.click(inviteButton());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t.invite.sent));
    const snapshot = {
      status: screen.getByRole('status').textContent,
      email: (emailInput() as HTMLInputElement).value,
      role: screen.getByRole('combobox', { name: t.invite.role }).textContent,
      alerts: screen.queryAllByRole('alert').map((alert) => alert.textContent),
      invalid: emailInput().getAttribute('aria-invalid'),
    };
    const bodies = requestsOf(backend, 'invite').map((request) => request.body);
    view.unmount();
    return { snapshot, bodies };
  }

  it('el mensaje y el estado son idénticos con cuenta, sin cuenta y ya miembro (SEC-014)', async () => {
    const withAccount = await inviteAndSnapshot(INVITEE.email);
    const withoutAccount = await inviteAndSnapshot('nadie@example.com');
    const alreadyMember = await inviteAndSnapshot(MEMBER.email);

    expect(withAccount.snapshot).toEqual({
      status: t.invite.sent,
      email: '',
      role: t.roles.member,
      alerts: [],
      invalid: null,
    });
    expect(withoutAccount.snapshot).toEqual(withAccount.snapshot);
    expect(alreadyMember.snapshot).toEqual(withAccount.snapshot);
    // Payload cerrado: solo { email, role }.
    expect(withAccount.bodies).toEqual([{ email: INVITEE.email, role: 'member' }]);
    expect(withoutAccount.bodies).toEqual([{ email: 'nadie@example.com', role: 'member' }]);
  });

  it('invita como owner si se elige el rol, y la invitación aparece en pendientes', async () => {
    const { backend } = renderSettings();
    await ownerView();
    await userEvent.type(emailInput(), ' nueva@example.com ');
    await userEvent.click(screen.getByRole('combobox', { name: t.invite.role }));
    await userEvent.click(await screen.findByRole('option', { name: t.roles.owner }));
    await userEvent.click(inviteButton());

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t.invite.sent));
    expect(requestsOf(backend, 'invite').map((request) => request.body)).toEqual([
      { email: 'nueva@example.com', role: 'owner' },
    ]);
    expect(within(await invitationsTable()).getByText('nueva@example.com')).toBeInTheDocument();
  });

  it('valida el email antes de enviar', async () => {
    const { backend } = renderSettings();
    await ownerView();
    await userEvent.type(emailInput(), 'no-es-un-email');
    await userEvent.click(inviteButton());
    expect(await screen.findByText(t.invite.emailInvalid)).toBeInTheDocument();
    expect(requestsOf(backend, 'invite')).toHaveLength(0);
  });

  it('un 429 muestra la espera de Retry-After y no el mensaje neutro', async () => {
    renderSettings({
      override: { invite: () => errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '120' } }) },
    });
    await ownerView();
    await userEvent.type(emailInput(), INVITEE.email);
    await userEvent.click(inviteButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Espera 2 minutos');
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(emailInput()).toHaveValue(INVITEE.email);
  });

  it('un 422 QUOTA_EXCEEDED muestra el mensaje de cuota de miembros', async () => {
    renderSettings({ memberQuotaReached: true });
    await ownerView();
    await userEvent.type(emailInput(), INVITEE.email);
    await userEvent.click(inviteButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(t.invite.quotaExceeded);
  });

  it('los details de un 400 se muestran en el campo email', async () => {
    renderSettings({
      override: {
        invite: () =>
          errorResponse(400, 'VALIDATION_ERROR', { details: [{ field: 'email', message: 'Email rechazado' }] }),
      },
    });
    await ownerView();
    await userEvent.type(emailInput(), INVITEE.email);
    await userEvent.click(inviteButton());
    expect(await screen.findByText('Email rechazado')).toBeInTheDocument();
    expect(emailInput()).toHaveAttribute('aria-invalid', 'true');
  });

  it('un 422 PROJECT_ARCHIVED muestra un toast y el proyecto recargado oculta invitar', async () => {
    const { backend } = renderSettings();
    await ownerView();
    (backend.state.projects[0] as { archived: boolean }).archived = true;
    await userEvent.type(emailInput(), INVITEE.email);
    await userEvent.click(inviteButton());

    expect(await screen.findByText(t.errors.archived)).toBeInTheDocument();
    await waitFor(() => expect(inviteForm()).not.toBeInTheDocument());
  });
});

describe('ajustes F6: invitaciones pendientes', () => {
  it('cancelar pide confirmación y la quita de la tabla', async () => {
    const { backend } = renderSettings({ invitations: [makeInvitation()] });
    await ownerView();
    await invitationsTable();

    await userEvent.click(cancelButton(INVITEE.email) as HTMLElement);
    await confirm(t.pendingInvitations.confirmTitle, t.pendingInvitations.keep);
    expect(requestsOf(backend, 'cancelInvitation')).toHaveLength(0);

    await userEvent.click(cancelButton(INVITEE.email) as HTMLElement);
    await confirm(t.pendingInvitations.confirmTitle, t.pendingInvitations.confirm);

    expect(await screen.findByText(t.pendingInvitations.cancelled)).toBeInTheDocument();
    expect(await screen.findByText(t.pendingInvitations.empty)).toBeInTheDocument();
    expect(requestsOf(backend, 'cancelInvitation')[0]?.url).toContain(`/invitations/${INVITATION_ID}`);
  });

  it('un 404 INVITATION_NOT_FOUND (ya aceptada o caducada) avisa y recarga la tabla', async () => {
    const { backend } = renderSettings({ invitations: [makeInvitation()] });
    await ownerView();
    await invitationsTable();
    (backend.state.invitations[0] as { status: string }).status = 'accepted';

    await userEvent.click(cancelButton(INVITEE.email) as HTMLElement);
    await confirm(t.pendingInvitations.confirmTitle, t.pendingInvitations.confirm);

    expect(await screen.findByText(t.pendingInvitations.gone)).toBeInTheDocument();
    expect(await screen.findByText(t.pendingInvitations.empty)).toBeInTheDocument();
  });
});

describe('ajustes F6: miembros', () => {
  it('cambia el rol de otro miembro sin confirmación y envía solo { role }', async () => {
    const { backend } = renderSettings();
    await ownerView();

    await chooseRole(MEMBER.name, t.roles.owner);

    expect(await screen.findByText(t.members.roleChanged)).toBeInTheDocument();
    expect(requestsOf(backend, 'changeRole').map((request) => request.body)).toEqual([{ role: 'owner' }]);
    await waitFor(() => expect(roleSelect(MEMBER.name)).toHaveTextContent(t.roles.owner));
  });

  it('degradarse a sí mismo pide confirmación y lleva al resumen', async () => {
    const { backend, router } = renderSettings({ projects: [twoOwners()] });
    await ownerView();

    await chooseRole(OWNER.name, t.roles.member);
    await confirm(t.members.demoteConfirmTitle, t.members.cancel);
    expect(requestsOf(backend, 'changeRole')).toHaveLength(0);
    expect(roleSelect(OWNER.name)).toHaveTextContent(t.roles.owner);

    await chooseRole(OWNER.name, t.roles.member);
    await confirm(t.members.demoteConfirmTitle, t.members.demoteConfirm);

    expect(await screen.findByText(t.members.demoted)).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe(`/projects/${PROJECT_ID}`));
    expect(await screen.findByRole('heading', { level: 1, name: 'Web corporativa' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: t.forbidden.title })).not.toBeInTheDocument();
  });

  it('un 422 LAST_OWNER al degradarse se muestra como mensaje y no cambia nada', async () => {
    const { router } = renderSettings();
    await ownerView();

    await chooseRole(OWNER.name, t.roles.member);
    await confirm(t.members.demoteConfirmTitle, t.members.demoteConfirm);

    expect(await screen.findByText(t.errors.lastOwner)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/projects/${PROJECT_ID}/settings`);
    expect(roleSelect(OWNER.name)).toHaveTextContent(t.roles.owner);
  });

  it('quitar pide confirmación y el miembro desaparece', async () => {
    const { backend } = renderSettings();
    await ownerView();

    await userEvent.click(removeButton(MEMBER.name) as HTMLElement);
    await confirm(t.members.removeConfirmTitle, t.members.removeConfirm);

    expect(await screen.findByText(t.members.removed)).toBeInTheDocument();
    await waitFor(() => expect(removeButton(MEMBER.name)).not.toBeInTheDocument());
    expect(requestsOf(backend, 'removeMember')[0]?.url).toContain(`/members/${MEMBER.id}`);
  });

  it('un 422 LAST_OWNER al quitar se muestra como mensaje', async () => {
    renderSettings({ projects: [twoOwners()], override: { removeMember: () => errorResponse(422, 'LAST_OWNER') } });
    await ownerView();

    await userEvent.click(removeButton(OTHER_OWNER.name) as HTMLElement);
    await confirm(t.members.removeConfirmTitle, t.members.removeConfirm);

    expect(await screen.findByText(t.errors.lastOwner)).toBeInTheDocument();
    expect(removeButton(OTHER_OWNER.name)).toBeInTheDocument();
  });

  it('un 404 MEMBER_NOT_FOUND (ya se fue) avisa y recarga los miembros', async () => {
    const { backend } = renderSettings();
    await ownerView();
    const project = backend.state.projects[0];
    if (project) {
      project.members = project.members.filter((member) => member.user.id !== MEMBER.id);
    }

    await chooseRole(MEMBER.name, t.roles.owner);

    expect(await screen.findByText(t.errors.memberGone)).toBeInTheDocument();
    await waitFor(() => expect(roleSelect(MEMBER.name)).not.toBeInTheDocument());
  });

  it('un 403 tras perder el rol muestra la falta de permiso', async () => {
    const { backend } = renderSettings();
    await ownerView();
    const project = backend.state.projects[0];
    if (project) {
      project.members = [
        { user: OWNER, role: 'member' },
        { user: MEMBER, role: 'owner' },
      ];
    }

    await userEvent.click(removeButton(MEMBER.name) as HTMLElement);
    await confirm(t.members.removeConfirmTitle, t.members.removeConfirm);

    expect(await screen.findByText(t.errors.forbidden)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: t.forbidden.title })).toBeInTheDocument();
  });
});

describe('ajustes F6: proyecto archivado (tabla de §7.3)', () => {
  const archived = () => ({ projects: [makeProject({ archived: true })], invitations: [makeInvitation()] });

  it('invitar está oculto', async () => {
    const { backend } = renderSettings(archived());
    await ownerView();
    expect(inviteForm()).not.toBeInTheDocument();
    expect(requestsOf(backend, 'invite')).toHaveLength(0);
  });

  it('cambiar roles está oculto: los roles se muestran como distintivo', async () => {
    renderSettings(archived());
    await ownerView();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    const members = screen.getByRole('table', { name: t.members.caption });
    expect(within(members).getByText(t.roles.member)).toBeInTheDocument();
  });

  it('quitar miembros está permitido', async () => {
    const { backend } = renderSettings(archived());
    await ownerView();
    await userEvent.click(removeButton(MEMBER.name) as HTMLElement);
    await confirm(t.members.removeConfirmTitle, t.members.removeConfirm);
    expect(await screen.findByText(t.members.removed)).toBeInTheDocument();
    expect(requestsOf(backend, 'removeMember')).toHaveLength(1);
  });

  it('cancelar invitaciones está permitido', async () => {
    const { backend } = renderSettings(archived());
    await ownerView();
    await invitationsTable();
    await userEvent.click(cancelButton(INVITEE.email) as HTMLElement);
    await confirm(t.pendingInvitations.confirmTitle, t.pendingInvitations.confirm);
    expect(await screen.findByText(t.pendingInvitations.cancelled)).toBeInTheDocument();
    expect(requestsOf(backend, 'cancelInvitation')).toHaveLength(1);
  });
});
