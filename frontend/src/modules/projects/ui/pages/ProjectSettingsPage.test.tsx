// Ajustes del proyecto (plan-frontend F5, tareas 4 a 7; D-36): acciones solo para `owner`, solo
// lectura en archivados salvo desarchivar, payloads cerrados (REQ-Z03) y errores «desfasados».
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AuthProvider, createAuthDependencies } from '@/modules/auth';
import { Toaster } from '@/shared/ui/sonner';

import { renderProjectsRoutes, type WithAuth } from '../../infrastructure/__mocks__/projectsHarness';
import {
  createProjectsServer,
  errorResponse,
  makeProject,
  MEMBER,
  OWNER,
  PROJECT_ID,
  UNKNOWN_ID,
} from '../../infrastructure/__mocks__/projectsServer';
import { projectsTexts } from '../texts';

import { ProjectOverviewPage } from './ProjectOverviewPage';
import { ProjectSettingsPage } from './ProjectSettingsPage';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const withAuth: WithAuth = (client, children) => (
  <AuthProvider value={createAuthDependencies(client)}>{children}</AuthProvider>
);

const routes = [
  { path: '/projects/:projectId', element: <ProjectOverviewPage /> },
  { path: '/projects/:projectId/settings', element: <ProjectSettingsPage /> },
];

function renderSettings(initial: Parameters<typeof createProjectsServer>[0] = {}, id = PROJECT_ID) {
  const backend = createProjectsServer(initial);
  server.use(...backend.handlers);
  const rendered = renderProjectsRoutes(routes, `/projects/${id}/settings`, { withAuth, extra: <Toaster /> });
  return { ...rendered, backend };
}

const texts = projectsTexts.settings;
const nameInput = () => screen.getByLabelText(projectsTexts.fields.name);
const descriptionInput = () => screen.getByLabelText(projectsTexts.fields.description);
const saveButton = () => screen.queryByRole('button', { name: texts.edit.submit });
const archiveButton = () => screen.queryByRole('button', { name: texts.archive.submit });
const unarchiveButton = () => screen.queryByRole('button', { name: texts.unarchive.submit });
const ownerView = () => screen.findByRole('heading', { level: 1, name: texts.title });
const requestsOf = (backend: ReturnType<typeof renderSettings>['backend'], route: string) =>
  backend.state.requests.filter((request) => request.route === route);

describe('ProjectSettingsPage: owner y member', () => {
  it('un owner ve la edición y archivar', async () => {
    renderSettings({ actor: OWNER });
    expect(await ownerView()).toBeInTheDocument();
    expect(nameInput()).toHaveValue('Web corporativa');
    expect(nameInput()).toBeEnabled();
    expect(saveButton()).toBeInTheDocument();
    expect(archiveButton()).toBeInTheDocument();
    expect(unarchiveButton()).not.toBeInTheDocument();
  });

  it('un member ve la falta de permiso con enlace al resumen, sin ninguna acción (D-36)', async () => {
    const { backend } = renderSettings({ actor: MEMBER });
    expect(await screen.findByRole('heading', { level: 1, name: projectsTexts.forbidden.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: projectsTexts.forbidden.back })).toHaveAttribute(
      'href',
      `/projects/${PROJECT_ID}`,
    );
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(saveButton()).not.toBeInTheDocument();
    expect(archiveButton()).not.toBeInTheDocument();
    expect(unarchiveButton()).not.toBeInTheDocument();
    expect(requestsOf(backend, 'update')).toHaveLength(0);
  });

  it('un 404 muestra «no encontrado»', async () => {
    renderSettings({}, UNKNOWN_ID);
    expect(await screen.findByRole('heading', { level: 1, name: projectsTexts.notFound.title })).toBeInTheDocument();
  });
});

describe('ProjectSettingsPage: edición', () => {
  it('sin cambios no se puede guardar ni se envía nada', async () => {
    const { backend } = renderSettings();
    await ownerView();
    expect(saveButton()).toBeDisabled();

    await userEvent.type(nameInput(), '  ');
    expect(saveButton()).toBeDisabled();
    expect(requestsOf(backend, 'update')).toHaveLength(0);
  });

  it('envía solo el campo que cambia (REQ-Z03)', async () => {
    const { backend } = renderSettings();
    await ownerView();

    await userEvent.clear(nameInput());
    await userEvent.type(nameInput(), ' Web nueva ');
    await userEvent.click(saveButton() as HTMLElement);

    expect(await screen.findByText(texts.edit.success)).toBeInTheDocument();
    expect(requestsOf(backend, 'update').map((request) => request.body)).toEqual([{ name: 'Web nueva' }]);
    await waitFor(() => expect(nameInput()).toHaveValue('Web nueva'));
    expect(saveButton()).toBeDisabled();
  });

  it('vaciar la descripción envía solo { description: "" }', async () => {
    const { backend } = renderSettings();
    await ownerView();

    await userEvent.clear(descriptionInput());
    await userEvent.click(saveButton() as HTMLElement);

    await waitFor(() =>
      expect(requestsOf(backend, 'update').map((request) => request.body)).toEqual([{ description: '' }]),
    );
  });

  it('los details de un 400 se muestran en su campo', async () => {
    renderSettings({
      override: {
        update: () =>
          errorResponse(400, 'VALIDATION_ERROR', { details: [{ field: 'name', message: 'Nombre rechazado' }] }),
      },
    });
    await ownerView();

    await userEvent.type(nameInput(), ' 2');
    await userEvent.click(saveButton() as HTMLElement);

    expect(await screen.findByText('Nombre rechazado')).toBeInTheDocument();
    expect(nameInput()).toHaveAttribute('aria-invalid', 'true');
  });

  it('un 422 PROJECT_ARCHIVED muestra un toast y recarga el proyecto, que pasa a solo lectura', async () => {
    const { backend } = renderSettings();
    await ownerView();
    // Otro owner lo archiva mientras se edita.
    (backend.state.projects[0] as { archived: boolean }).archived = true;

    await userEvent.type(nameInput(), ' 2');
    await userEvent.click(saveButton() as HTMLElement);

    expect(await screen.findByText(projectsTexts.errors.archived)).toBeInTheDocument();
    expect(await screen.findByRole('note')).toHaveTextContent(projectsTexts.archivedNotice.title);
    expect(saveButton()).not.toBeInTheDocument();
    expect(nameInput()).toBeDisabled();
    expect(unarchiveButton()).toBeInTheDocument();
  });

  it('un 403 FORBIDDEN muestra la falta de permiso y recarga el proyecto (el rol ha cambiado)', async () => {
    const { backend } = renderSettings();
    await ownerView();
    // Otro owner lo degrada mientras edita.
    const project = backend.state.projects[0];
    if (project) {
      project.members = [
        { user: OWNER, role: 'member' },
        { user: MEMBER, role: 'owner' },
      ];
    }

    await userEvent.type(nameInput(), ' 2');
    await userEvent.click(saveButton() as HTMLElement);

    expect(await screen.findByText(projectsTexts.errors.forbidden)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: projectsTexts.forbidden.title })).toBeInTheDocument();
  });

  it('un 404 al guardar (ya no soy miembro) muestra «no encontrado»', async () => {
    const { backend } = renderSettings();
    await ownerView();
    backend.state.projects = [];

    await userEvent.type(nameInput(), ' 2');
    await userEvent.click(saveButton() as HTMLElement);

    expect(await screen.findByRole('heading', { level: 1, name: projectsTexts.notFound.title })).toBeInTheDocument();
  });
});

describe('ProjectSettingsPage: archivar y desarchivar', () => {
  it('archivar pide confirmación y deja el proyecto de solo lectura', async () => {
    const { backend } = renderSettings();
    await ownerView();

    await userEvent.click(archiveButton() as HTMLElement);
    const dialog = await screen.findByRole('alertdialog', { name: texts.archive.confirmTitle });
    expect(requestsOf(backend, 'archive')).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: texts.archive.confirm }));

    expect(await screen.findByText(texts.archive.success)).toBeInTheDocument();
    expect(await screen.findByRole('note')).toHaveTextContent(projectsTexts.archivedNotice.title);
    expect(requestsOf(backend, 'archive')).toHaveLength(1);
    expect(nameInput()).toBeDisabled();
  });

  it('cancelar la confirmación no archiva', async () => {
    const { backend } = renderSettings();
    await ownerView();

    await userEvent.click(archiveButton() as HTMLElement);
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: texts.archive.cancel }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(requestsOf(backend, 'archive')).toHaveLength(0);
  });

  it('en un archivado el owner solo puede desarchivar y quitar miembros (tabla de §7.3): ninguna otra escritura', async () => {
    const { backend } = renderSettings({ projects: [makeProject({ archived: true })] });
    await ownerView();

    expect(screen.getByRole('note')).toHaveTextContent(projectsTexts.archivedNotice.ownerDescription);
    expect(saveButton()).not.toBeInTheDocument();
    expect(archiveButton()).not.toBeInTheDocument();
    expect(nameInput()).toBeDisabled();
    expect(descriptionInput()).toBeDisabled();
    // Quitar miembros está permitido en un archivado (FE-F6); cambiar roles e invitar, no.
    expect(await screen.findByText(projectsTexts.pendingInvitations.empty)).toBeInTheDocument();
    const writeButtons = screen.getAllByRole('button').filter((button) => !button.hasAttribute('disabled'));
    expect(writeButtons.map((button) => button.textContent)).toEqual([
      projectsTexts.members.remove,
      texts.unarchive.submit,
    ]);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    await userEvent.click(unarchiveButton() as HTMLElement);
    expect(await screen.findByText(texts.unarchive.success)).toBeInTheDocument();
    await waitFor(() => expect(nameInput()).toBeEnabled());
    expect(requestsOf(backend, 'unarchive')).toHaveLength(1);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('en un archivado un member no ve ninguna acción', async () => {
    renderSettings({ actor: MEMBER, projects: [makeProject({ archived: true })] });
    expect(await screen.findByRole('heading', { level: 1, name: projectsTexts.forbidden.title })).toBeInTheDocument();
    expect(unarchiveButton()).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('un error al archivar se muestra como toast', async () => {
    renderSettings({ override: { archive: () => errorResponse(403, 'FORBIDDEN') } });
    await ownerView();

    await userEvent.click(archiveButton() as HTMLElement);
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: texts.archive.confirm }),
    );

    expect(await screen.findByText(projectsTexts.errors.forbidden)).toBeInTheDocument();
  });
});
