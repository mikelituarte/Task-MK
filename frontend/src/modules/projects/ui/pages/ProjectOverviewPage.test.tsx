// Resumen del proyecto (plan-frontend F5, tarea 4; D-34): permisos, email solo si llega, archivado y
// «no encontrado» sin motivo (SEC-015, SEC-017, REQ-Z01).
import { screen } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AuthProvider, createAuthDependencies } from '@/modules/auth';

import { renderProjectsRoutes, type WithAuth } from '../../infrastructure/__mocks__/projectsHarness';
import {
  createProjectsServer,
  makeProject,
  MEMBER,
  OWNER,
  PROJECT_ID,
  UNKNOWN_ID,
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

function renderAt(path: string, initial: Parameters<typeof createProjectsServer>[0] = {}) {
  const backend = createProjectsServer(initial);
  server.use(...backend.handlers);
  renderProjectsRoutes([{ path: '/projects/:projectId', element: <ProjectOverviewPage /> }], path, { withAuth });
  return backend;
}

const settingsLink = () => screen.queryByRole('link', { name: projectsTexts.overview.settings });

describe('ProjectOverviewPage', () => {
  it('como owner: datos, miembros con email, enlace a tareas y a ajustes', async () => {
    renderAt(`/projects/${PROJECT_ID}`, { actor: OWNER });

    expect(await screen.findByRole('heading', { level: 1, name: 'Web corporativa' })).toBeInTheDocument();
    expect(screen.getByText('WEB')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: projectsTexts.overview.tasks })).toHaveAttribute(
      'href',
      `/projects/${PROJECT_ID}/tasks`,
    );
    expect(await screen.findByRole('link', { name: projectsTexts.overview.settings })).toHaveAttribute(
      'href',
      `/projects/${PROJECT_ID}/settings`,
    );
    expect(screen.getByRole('columnheader', { name: projectsTexts.overview.columns.email })).toBeInTheDocument();
    expect(screen.getByText(OWNER.email)).toBeInTheDocument();
    expect(screen.getByText(MEMBER.email)).toBeInTheDocument();
  });

  it('como member: sin enlace a ajustes y sin emails (no llegan en la respuesta)', async () => {
    renderAt(`/projects/${PROJECT_ID}`, { actor: MEMBER });

    expect(await screen.findByRole('heading', { level: 1, name: 'Web corporativa' })).toBeInTheDocument();
    // Espera a que la sesión resuelva el usuario: «(tú)» aparece en su fila.
    expect(await screen.findByText(projectsTexts.overview.you)).toBeInTheDocument();
    expect(settingsLink()).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: projectsTexts.overview.columns.email })).not.toBeInTheDocument();
    expect(screen.queryByText(/@example\.com/u)).not.toBeInTheDocument();
    expect(screen.getByText(OWNER.name)).toBeInTheDocument();
    expect(screen.getByText(MEMBER.name)).toBeInTheDocument();
  });

  it('la descripción se muestra como texto plano, también con HTML y javascript:', async () => {
    const description = '<img src=x onerror="alert(1)"><script>alert(2)</script>\n[enlace](javascript:alert(3))';
    renderAt(`/projects/${PROJECT_ID}`, { projects: [makeProject({ description })] });

    const paragraph = await screen.findByText(
      (_content, element) => element?.tagName === 'P' && element.textContent === description,
    );
    expect(paragraph.children).toHaveLength(0);
    expect(document.querySelector('script, img')).toBeNull();
    expect(screen.queryByRole('link', { name: 'enlace' })).not.toBeInTheDocument();
  });

  it('sin descripción muestra el texto por defecto', async () => {
    renderAt(`/projects/${PROJECT_ID}`, { projects: [makeProject({ description: '' })] });
    expect(await screen.findByText(projectsTexts.overview.noDescription)).toBeInTheDocument();
  });

  it('un proyecto archivado muestra el aviso de solo lectura', async () => {
    renderAt(`/projects/${PROJECT_ID}`, { actor: MEMBER, projects: [makeProject({ archived: true })] });
    expect(await screen.findByRole('note')).toHaveTextContent(projectsTexts.archivedNotice.title);
    expect(screen.getByRole('note')).toHaveTextContent(projectsTexts.archivedNotice.description);
  });

  it.each([
    ['inexistente', UNKNOWN_ID, {}],
    ['sin acceso', PROJECT_ID, { actor: { id: 'eeeeeeeeeeeeeeeeeeeeeeee', name: 'Eva', email: 'eva@example.com' } }],
  ] as const)('un 404 (%s) muestra «no encontrado» sin indicar el motivo', async (_case, id, initial) => {
    renderAt(`/projects/${id}`, initial);
    expect(await screen.findByRole('heading', { level: 1, name: projectsTexts.notFound.title })).toBeInTheDocument();
    expect(screen.getByText(projectsTexts.notFound.description)).toBeInTheDocument();
    expect(screen.queryByText(/Mensaje del backend/u)).not.toBeInTheDocument();
  });

  it('un ID mal formado muestra «no encontrado» sin llamar a la API', async () => {
    const backend = renderAt('/projects/p1');
    expect(await screen.findByRole('heading', { level: 1, name: projectsTexts.notFound.title })).toBeInTheDocument();
    expect(backend.state.calls.get).toBe(0);
  });
});
