// Listado y alta de proyectos (plan-frontend F5, tarea 4) con el adaptador real y MSW.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AuthProvider, createAuthDependencies } from '@/modules/auth';
import { sharedTexts } from '@/shared/ui/texts';
import { Toaster } from '@/shared/ui/sonner';

import { renderProjectsRoutes, type WithAuth } from '../../infrastructure/__mocks__/projectsHarness';
import {
  ARCHIVED_ID,
  createProjectsServer,
  errorResponse,
  makeProject,
  MEMBER,
} from '../../infrastructure/__mocks__/projectsServer';
import { projectsTexts } from '../texts';

import { ProjectOverviewPage } from './ProjectOverviewPage';
import { ProjectsPage } from './ProjectsPage';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const withAuth: WithAuth = (client, children) => (
  <AuthProvider value={createAuthDependencies(client)}>{children}</AuthProvider>
);

const routes = [
  { path: '/projects', element: <ProjectsPage /> },
  { path: '/projects/:projectId', element: <ProjectOverviewPage /> },
];

function renderAt(path: string, initial: Parameters<typeof createProjectsServer>[0] = {}) {
  const backend = createProjectsServer(initial);
  server.use(...backend.handlers);
  const rendered = renderProjectsRoutes(routes, path, { withAuth, extra: <Toaster /> });
  return { ...rendered, backend };
}

const listRequests = (backend: ReturnType<typeof renderAt>['backend']) =>
  backend.state.requests.filter((request) => request.route === 'list').map((request) => new URL(request.url));

function manyProjects(count: number) {
  return Array.from({ length: count }, (_, index) =>
    makeProject({
      id: `${'e'.repeat(20)}${String(index).padStart(4, '0')}`,
      key: `P${String.fromCharCode(65 + (index % 26))}${String.fromCharCode(65 + Math.floor(index / 26))}`,
      name: `Proyecto ${index}`,
      // Fechas distintas: el más reciente es el de mayor índice.
      createdAt: new Date(Date.UTC(2026, 10, 1) + index * 3_600_000).toISOString(),
    }),
  );
}

describe('ProjectsPage', () => {
  it('lista los proyectos con el rol, el distintivo de archivado y enlace al resumen', async () => {
    renderAt('/projects', {
      actor: MEMBER,
      projects: [
        makeProject(),
        makeProject({
          id: ARCHIVED_ID,
          key: 'OLD',
          name: 'Antiguo',
          archived: true,
          createdAt: '2026-11-01T10:00:00.000Z',
        }),
      ],
    });

    const rows = await screen.findAllByRole('row');
    expect(rows).toHaveLength(3);
    const archivedRow = rows[2] as HTMLElement;
    expect(within(archivedRow).getByText(projectsTexts.archivedBadge)).toBeInTheDocument();
    // El rol sale del usuario de la sesión (`GET /auth/me`), que llega después del listado.
    expect(await within(archivedRow).findByText(projectsTexts.roles.member)).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).queryByText(projectsTexts.archivedBadge)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Antiguo' })).toHaveAttribute('href', `/projects/${ARCHIVED_ID}`);
  });

  it('muestra el estado vacío sin proyectos', async () => {
    renderAt('/projects', { projects: [] });
    expect(await screen.findByText(projectsTexts.list.emptyTitle)).toBeInTheDocument();
  });

  it('la página vive en la URL y la primera no aparece', async () => {
    const { backend, router } = renderAt('/projects', { projects: manyProjects(45) });

    expect(await screen.findByText(sharedTexts.pagination.pageOf(1, 3))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: sharedTexts.pagination.next }));
    expect(await screen.findByText(sharedTexts.pagination.pageOf(2, 3))).toBeInTheDocument();
    expect(router.state.location.search).toBe('?page=2');
    await waitFor(() => expect(listRequests(backend).at(-1)?.searchParams.get('page')).toBe('2'));
    expect(await screen.findByRole('link', { name: 'Proyecto 20' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: sharedTexts.pagination.previous }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it.each(['abc', '0', '1001', '-3'])('una page no válida (%s) pide la primera, sin 400', async (page) => {
    const { backend } = renderAt(`/projects?page=${page}`, { projects: manyProjects(3) });
    await screen.findByText(sharedTexts.pagination.pageOf(1, 1));
    expect(listRequests(backend).map((url) => url.searchParams.get('page'))).toEqual(['1']);
  });

  it('una page fuera de rango se sustituye por la última con datos', async () => {
    const { router } = renderAt('/projects?page=9', { projects: manyProjects(25) });
    expect(await screen.findByText(sharedTexts.pagination.pageOf(2, 2))).toBeInTheDocument();
    expect(router.state.location.search).toBe('?page=2');
  });

  it('un error de carga muestra el error con reintento', async () => {
    renderAt('/projects', { override: { list: () => errorResponse(429, 'RATE_LIMITED') } });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: sharedTexts.states.retry })).toBeInTheDocument();
  });
});

describe('alta de proyecto', () => {
  async function openDialog() {
    await userEvent.click(await screen.findByRole('button', { name: projectsTexts.list.create }));
    return screen.findByRole('dialog', { name: projectsTexts.create.title });
  }

  const field = (dialog: HTMLElement, label: string) => within(dialog).getByLabelText(label);

  it('crea el proyecto, convierte la clave a mayúsculas y navega al resumen', async () => {
    const { backend, router } = renderAt('/projects', { projects: [] });
    const dialog = await openDialog();

    await userEvent.type(field(dialog, projectsTexts.fields.key), 'app');
    expect(field(dialog, projectsTexts.fields.key)).toHaveValue('APP');
    await userEvent.type(field(dialog, projectsTexts.fields.name), '  Aplicación móvil ');
    await userEvent.click(within(dialog).getByRole('button', { name: projectsTexts.create.submit }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Aplicación móvil' })).toBeInTheDocument();
    expect(router.state.location.pathname).toMatch(/^\/projects\/[0-9a-f]{24}$/u);
    const create = backend.state.requests.find((request) => request.route === 'create');
    // Sin description vacía y con name recortado: solo campos permitidos.
    expect(create?.body).toEqual({ key: 'APP', name: 'Aplicación móvil' });
    expect(await screen.findByText(projectsTexts.create.success)).toBeInTheDocument();
  });

  it('valida en el cliente sin llamar a la API', async () => {
    const { backend } = renderAt('/projects', { projects: [] });
    const dialog = await openDialog();

    await userEvent.type(field(dialog, projectsTexts.fields.key), 'a1');
    await userEvent.type(field(dialog, projectsTexts.fields.name), 'ab');
    await userEvent.click(within(dialog).getByRole('button', { name: projectsTexts.create.submit }));

    expect(await within(dialog).findByText(projectsTexts.validation.keyInvalid)).toBeInTheDocument();
    expect(within(dialog).getByText(projectsTexts.validation.nameTooShort)).toBeInTheDocument();
    expect(field(dialog, projectsTexts.fields.key)).toHaveAttribute('aria-invalid', 'true');
    expect(backend.state.calls.create).toBe(0);
  });

  it('un 409 PROJECT_KEY_TAKEN se muestra en el campo key', async () => {
    renderAt('/projects', { projects: [makeProject({ key: 'APP' })] });
    const dialog = await openDialog();

    await userEvent.type(field(dialog, projectsTexts.fields.key), 'APP');
    await userEvent.type(field(dialog, projectsTexts.fields.name), 'Aplicación');
    await userEvent.click(within(dialog).getByRole('button', { name: projectsTexts.create.submit }));

    expect(await within(dialog).findByText(projectsTexts.errors.keyTaken)).toBeInTheDocument();
    expect(field(dialog, projectsTexts.fields.key)).toHaveAttribute('aria-invalid', 'true');
    expect(field(dialog, projectsTexts.fields.key)).toHaveFocus();
  });

  it('un 422 QUOTA_EXCEEDED muestra el mensaje específico', async () => {
    renderAt('/projects', { projects: [], quotaReached: true });
    const dialog = await openDialog();

    await userEvent.type(field(dialog, projectsTexts.fields.key), 'APP');
    await userEvent.type(field(dialog, projectsTexts.fields.name), 'Aplicación');
    await userEvent.click(within(dialog).getByRole('button', { name: projectsTexts.create.submit }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(projectsTexts.errors.quotaExceeded);
  });

  it('los details de un 400 se asignan a sus campos', async () => {
    renderAt('/projects', {
      projects: [],
      override: {
        create: () =>
          errorResponse(400, 'VALIDATION_ERROR', {
            details: [
              { field: 'name', message: 'Nombre rechazado por el backend' },
              { field: 'description', message: 'Descripción rechazada por el backend' },
            ],
          }),
      },
    });
    const dialog = await openDialog();

    await userEvent.type(field(dialog, projectsTexts.fields.key), 'APP');
    await userEvent.type(field(dialog, projectsTexts.fields.name), 'Aplicación');
    await userEvent.type(field(dialog, projectsTexts.fields.description), 'Texto');
    await userEvent.click(within(dialog).getByRole('button', { name: projectsTexts.create.submit }));

    expect(await within(dialog).findByText('Nombre rechazado por el backend')).toBeInTheDocument();
    expect(within(dialog).getByText('Descripción rechazada por el backend')).toBeInTheDocument();
    expect(field(dialog, projectsTexts.fields.name)).toHaveFocus();
  });
});
