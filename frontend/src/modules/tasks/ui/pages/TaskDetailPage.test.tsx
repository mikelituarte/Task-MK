// Panel lateral y formulario de tareas (plan-frontend F7, tarea 5): «no encontrado» (SEC-015), texto
// inerte (REQ-C07), edición con solo los campos cambiados (REQ-Z03), «Antiguo miembro» (D-19, D-34),
// `dueDate` en UTC (D-37), aviso de credenciales (SEC-051), eliminar por rol y proyectos archivados.
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { toast } from 'sonner';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AuthProvider, createAuthDependencies } from '@/modules/auth';
import { createProjectsDependencies, ProjectsProvider } from '@/modules/projects';
import { Toaster } from '@/shared/ui/sonner';

import type { TaskView } from '../../application';
import {
  renderTasksScenario,
  stubPointerApis,
  taskPath,
  tasksPath,
  type WithModules,
} from '../../infrastructure/__mocks__/tasksHarness';
import {
  AUTHOR,
  createTasksServer,
  errorResponse,
  FORMER_ID,
  makeProject,
  makeTask,
  MEMBER,
  OTHER_PROJECT_ID,
  OWNER,
  PROJECT_ID,
  requestsOf,
  TASK_ID,
  UNKNOWN_ID,
} from '../../infrastructure/__mocks__/tasksServer';
import { TaskDetailPage } from './TaskDetailPage';
import { TasksPage } from './TasksPage';
import { tasksTexts } from '../texts';

const server = setupServer();

beforeAll(() => {
  // Rutas, Radix y MSW completos: con toda la suite en paralelo, 1 s de espera no siempre basta.
  configure({ asyncUtilTimeout: 5000 });
  stubPointerApis();
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  toast.dismiss();
  vi.unstubAllEnvs();
});
afterAll(() => server.close());

const withModules: WithModules = (client, children) => (
  <AuthProvider value={createAuthDependencies(client)}>
    <ProjectsProvider value={createProjectsDependencies(client)}>{children}</ProjectsProvider>
  </AuthProvider>
);

const routes = [
  {
    path: '/projects/:projectId/tasks',
    element: <TasksPage />,
    children: [{ path: ':taskId', element: <TaskDetailPage /> }],
  },
];

function renderTasksPage(
  path: string,
  initial: Parameters<typeof createTasksServer>[0] = {},
  { view = 'table' }: { view?: TaskView } = {},
) {
  return renderTasksScenario({ server, routes, path, withModules, extra: <Toaster />, initial, view });
}

const t = tasksTexts;
const TITLE = 'Revisar el formulario de alta';
const panel = (name = TITLE) => screen.findByRole('dialog', { name });
const notFound = () => screen.findByRole('dialog', { name: t.notFound.title });
const editForm = () => screen.findByRole('form', { name: t.detail.editTitle('WEB-1') });

async function startEditing() {
  await userEvent.click(within(await panel()).getByRole('button', { name: t.detail.edit }));
  return editForm();
}

async function choose(label: string, option: string) {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

// Literal `javascript:` por composición (regla de ESLint de F0).
const SCRIPT_SCHEME = ['java', 'script', ':'].join('');

// Esquema de URL peligroso tras quitar espacios y caracteres de control.
function isDangerousHref(href: string): boolean {
  const normalized = [...href]
    .filter((char) => char.charCodeAt(0) > 0x20 && char.charCodeAt(0) !== 0x7f)
    .join('')
    .toLowerCase();
  return [SCRIPT_SCHEME, 'data:', ['vb', 'script', ':'].join('')].some((scheme) => normalized.startsWith(scheme));
}

describe('panel: no encontrado (SEC-015)', () => {
  it('muestra el detalle de la tarea', async () => {
    renderTasksPage(taskPath(TASK_ID));
    const dialog = await panel();
    expect(within(dialog).getByText('WEB-1')).toBeInTheDocument();
    expect(within(dialog).getByText(MEMBER.name)).toBeInTheDocument();
    expect(within(dialog).getByText(AUTHOR.name)).toBeInTheDocument();
    // La lista sigue detrás del panel.
    expect(screen.getByRole('heading', { level: 1, name: t.list.title, hidden: true })).toBeInTheDocument();
  });

  it('un 404 muestra «no encontrado» sin indicar el motivo', async () => {
    renderTasksPage(taskPath(UNKNOWN_ID));
    expect(within(await notFound()).getByText(t.notFound.description)).toBeInTheDocument();
  });

  it('una tarea de otro proyecto muestra lo mismo que un 404', async () => {
    renderTasksPage(taskPath(TASK_ID), {
      projects: [makeProject(), makeProject({ id: OTHER_PROJECT_ID, key: 'OTR' })],
      tasks: [makeTask({ projectId: OTHER_PROJECT_ID })],
    });
    const dialog = await notFound();
    expect(within(dialog).getByText(t.notFound.description)).toBeInTheDocument();
    expect(within(dialog).queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('un ID mal formado da «no encontrado» sin petición', async () => {
    const { backend } = renderTasksPage(taskPath('..%2F..%2Fadmin'));
    await notFound();
    expect(backend.state.calls.get).toBe(0);
  });

  it('al cerrar vuelve a la lista conservando los filtros', async () => {
    const { router } = renderTasksPage(taskPath(TASK_ID, '?status=todo&sort=dueDate'));
    await panel();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(router.state.location.pathname).toBe(tasksPath()));
    expect(router.state.location.search).toBe('?status=todo&sort=dueDate');
  });

  it('el enlace de la tabla conserva los filtros al abrir el panel', async () => {
    const { router } = renderTasksPage(tasksPath('?priority=medium'));
    await userEvent.click(await screen.findByRole('link', { name: TITLE }));
    await panel();
    expect(router.state.location.search).toBe('?priority=medium');
  });
});

describe('REQ-C07: texto inerte', () => {
  const scheme = SCRIPT_SCHEME;
  const title = `<script>alert(1)</script> ${scheme}alert(2)`;
  const description = `<img src=x onerror=alert(3)>\n${scheme}alert(4)\n**negrita** https://example.com`;

  it('el título y la descripción se muestran como texto, sin HTML, enlaces ni markdown', async () => {
    renderTasksPage(taskPath(TASK_ID), { tasks: [makeTask({ title, description })] });
    const dialog = await panel(title);

    const paragraph = within(dialog).getByText((_content, element) => element?.textContent === description);
    expect(paragraph.tagName).toBe('P');
    // Conserva los saltos de línea como texto.
    expect(paragraph).toHaveClass('whitespace-pre-wrap');
    expect(dialog.querySelector('script, img, strong, b')).toBeNull();
    expect(within(dialog).queryAllByRole('link')).toHaveLength(0);

    // También en la tabla: el título es el texto de un enlace interno.
    const link = screen.getByRole('link', { name: title, hidden: true });
    expect(link.getAttribute('href')).toBe(tasksPath(`/${TASK_ID}`));
    for (const anchor of document.querySelectorAll('a')) {
      expect(isDangerousHref(anchor.getAttribute('href') ?? '')).toBe(false);
    }
    expect(document.querySelector('script')).toBeNull();
  });

  it('las mismas cadenas en el Kanban tampoco se interpretan', async () => {
    renderTasksPage(tasksPath(), { tasks: [makeTask({ title, description })] }, { view: 'kanban' });
    expect(await screen.findByRole('link', { name: title })).toBeInTheDocument();
    expect(document.querySelector('script, img')).toBeNull();
  });
});

describe('editar', () => {
  it('envía solo los campos cambiados, recortados', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    const form = await startEditing();
    const save = within(form).getByRole('button', { name: t.detail.save });
    expect(save).toBeDisabled();

    const title = within(form).getByLabelText(t.fields.title);
    await userEvent.clear(title);
    await userEvent.type(title, '  Título nuevo  ');
    await choose(t.fields.priority, t.priority.critical);
    await userEvent.click(save);

    await waitFor(() => expect(requestsOf(backend, 'update')).toHaveLength(1));
    expect(requestsOf(backend, 'update')[0]?.body).toEqual({ title: 'Título nuevo', priority: 'critical' });
    expect(await panel('Título nuevo')).toBeInTheDocument();
  });

  it('sin cambios no hay petición: «Guardar» sigue desactivado aunque se reescriba lo mismo', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    const form = await startEditing();
    const title = within(form).getByLabelText(t.fields.title);
    await userEvent.clear(title);
    await userEvent.type(title, `${TITLE}   `);
    expect(within(form).getByRole('button', { name: t.detail.save })).toBeDisabled();
    expect(backend.state.calls.update).toBe(0);
  });

  it('vacía con null y con cadena vacía', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    const form = await startEditing();
    await userEvent.clear(within(form).getByLabelText(t.fields.description));
    await choose(t.fields.assignee, t.unassigned);
    fireEvent.change(within(form).getByLabelText(t.fields.dueDate), { target: { value: '' } });
    await userEvent.clear(within(form).getByLabelText(t.fields.estimate));
    await userEvent.click(within(form).getByRole('button', { name: t.detail.save }));
    await waitFor(() => expect(requestsOf(backend, 'update')).toHaveLength(1));
    expect(requestsOf(backend, 'update')[0]?.body).toEqual({
      description: '',
      assigneeId: null,
      dueDate: null,
      estimate: null,
    });
  });

  it('valida como el backend: título corto tras recortar y estimación decimal, sin petición', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    const form = await startEditing();
    const title = within(form).getByLabelText(t.fields.title);
    await userEvent.clear(title);
    await userEvent.type(title, '  ab  ');
    const estimate = within(form).getByLabelText(t.fields.estimate);
    await userEvent.clear(estimate);
    await userEvent.type(estimate, '1.5');
    await userEvent.click(within(form).getByRole('button', { name: t.detail.save }));
    expect(await within(form).findByText(t.validation.titleTooShort)).toBeInTheDocument();
    expect(within(form).getByText(t.validation.estimateInvalid)).toBeInTheDocument();
    expect(backend.state.calls.update).toBe(0);
  });

  it('un 400 con details se muestra en sus campos', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    const form = await startEditing();
    backend.state.override.update = () =>
      errorResponse(400, 'VALIDATION_ERROR', { details: [{ field: 'title', message: 'Título rechazado' }] });
    await userEvent.type(within(form).getByLabelText(t.fields.title), ' más');
    await userEvent.click(within(form).getByRole('button', { name: t.detail.save }));
    expect(await within(form).findByText('Título rechazado')).toBeInTheDocument();
    expect(within(form).getByLabelText(t.fields.title)).toHaveAttribute('aria-invalid', 'true');
  });

  it('un 422 PROJECT_ARCHIVED avisa y el panel pasa a solo lectura', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    const form = await startEditing();
    backend.state.projects[0]!.archived = true;
    await userEvent.type(within(form).getByLabelText(t.fields.title), ' más');
    await userEvent.click(within(form).getByRole('button', { name: t.detail.save }));
    // El proyecto se invalida: el panel muestra el aviso de archivado y pierde las acciones.
    expect(await within(await panel()).findByRole('note')).toHaveTextContent('Proyecto archivado');
    await waitFor(() =>
      expect(screen.queryByRole('form', { name: t.detail.editTitle('WEB-1') })).not.toBeInTheDocument(),
    );
    expect(within(await panel()).queryByRole('button', { name: t.detail.edit })).not.toBeInTheDocument();
  });

  it('un 404 «desfasado» (tarea borrada mientras se editaba) acaba en «no encontrado»', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    const form = await startEditing();
    backend.state.tasks = [];
    await userEvent.type(within(form).getByLabelText(t.fields.title), ' más');
    await userEvent.click(within(form).getByRole('button', { name: t.detail.save }));
    expect(await notFound()).toBeInTheDocument();
  });
});

describe('D-19 y D-34: antiguo miembro', () => {
  it('muestra «Antiguo miembro», lo conserva en el selector y edita sin enviar assigneeId', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID), {
      tasks: [makeTask({ assigneeId: FORMER_ID, reporterId: FORMER_ID })],
    });
    const dialog = await panel();
    expect(within(dialog).getAllByText(t.formerMember)).toHaveLength(2);

    const form = await startEditing();
    expect(within(form).getByRole('combobox', { name: t.fields.assignee })).toHaveTextContent(t.formerMember);
    await choose(t.fields.type, t.type.bug);
    await userEvent.click(within(form).getByRole('button', { name: t.detail.save }));
    await waitFor(() => expect(requestsOf(backend, 'update')).toHaveLength(1));
    expect(requestsOf(backend, 'update')[0]?.body).toEqual({ type: 'bug' });
  });

  it('un 422 ASSIGNEE_NOT_MEMBER se muestra en el campo', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    const form = await startEditing();
    // Alguien deja el proyecto mientras se edita.
    backend.state.projects[0]!.members = backend.state.projects[0]!.members.filter(
      (member) => member.user.id !== AUTHOR.id,
    );
    await choose(t.fields.assignee, AUTHOR.name);
    await userEvent.click(within(form).getByRole('button', { name: t.detail.save }));
    expect(await within(form).findByText(t.errors.assigneeNotMember)).toBeInTheDocument();
    expect(within(form).getByRole('combobox', { name: t.fields.assignee })).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('D-37: dueDate en UTC con la zona del proceso distinta de UTC', () => {
  it('la fecha mostrada y la enviada no se desfasan un día', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(new Date('2027-03-01T00:00:00.000Z').getTimezoneOffset()).not.toBe(0);
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    expect(within(await panel()).getByText('1 mar 2027')).toBeInTheDocument();

    const form = await startEditing();
    const input = within(form).getByLabelText(t.fields.dueDate);
    expect(input).toHaveValue('2027-03-01');
    expect(input).toHaveAttribute('min', '2000-01-01');
    expect(input).toHaveAttribute('max', '2099-12-31');
    fireEvent.change(input, { target: { value: '2027-04-15' } });
    await userEvent.click(within(form).getByRole('button', { name: t.detail.save }));
    await waitFor(() => expect(requestsOf(backend, 'update')).toHaveLength(1));
    expect(requestsOf(backend, 'update')[0]?.body).toEqual({ dueDate: '2027-04-15T00:00:00.000Z' });
    expect(within(await panel()).getByText('15 abr 2027')).toBeInTheDocument();
  });
});

describe('eliminar', () => {
  it.each([
    ['owner', OWNER, true],
    ['autor (member)', AUTHOR, true],
    ['otro member', MEMBER, false],
  ] as const)('%s: «Eliminar» visible = %s', async (_role, actor, visible) => {
    renderTasksPage(taskPath(TASK_ID), { actor });
    const dialog = await panel();
    // Espera a la sesión (`/auth/me`) antes de decidir.
    await waitFor(() => expect(within(dialog).getByRole('button', { name: t.detail.edit })).toBeInTheDocument());
    if (visible) {
      expect(await within(dialog).findByRole('button', { name: t.detail.delete })).toBeInTheDocument();
    } else {
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(within(dialog).queryByRole('button', { name: t.detail.delete })).not.toBeInTheDocument();
    }
  });

  it('pide confirmación, cierra el panel conservando los filtros y la tarea desaparece', async () => {
    const { backend, router } = renderTasksPage(taskPath(TASK_ID, '?priority=medium'));
    const dialog = await panel();
    await userEvent.click(await within(dialog).findByRole('button', { name: t.detail.delete }));
    const confirm = await screen.findByRole('alertdialog', { name: t.deleteConfirm.title('WEB-1') });
    await userEvent.click(within(confirm).getByRole('button', { name: t.deleteConfirm.confirm }));

    await waitFor(() => expect(router.state.location.pathname).toBe(tasksPath()));
    expect(router.state.location.search).toBe('?priority=medium');
    expect(requestsOf(backend, 'remove')).toHaveLength(1);
    expect(await screen.findByText(t.deleteConfirm.success)).toBeInTheDocument();
    expect(await screen.findByText(t.list.noMatchesTitle)).toBeInTheDocument();
  });

  it('cancelar la confirmación no elimina', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    await userEvent.click(await within(await panel()).findByRole('button', { name: t.detail.delete }));
    const confirm = await screen.findByRole('alertdialog');
    await userEvent.click(within(confirm).getByRole('button', { name: t.deleteConfirm.cancel }));
    expect(backend.state.calls.remove).toBe(0);
  });

  it('un 403 «desfasado» (rol cambiado) avisa de la falta de permiso', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    await userEvent.click(await within(await panel()).findByRole('button', { name: t.detail.delete }));
    backend.state.override.remove = () => errorResponse(403, 'FORBIDDEN');
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: t.deleteConfirm.confirm }),
    );
    expect(await screen.findByText(t.errors.forbidden)).toBeInTheDocument();
  });
});

describe('proyecto archivado', () => {
  it('el panel no ofrece editar, eliminar ni cambiar de estado', async () => {
    renderTasksPage(taskPath(TASK_ID), { projects: [makeProject({ archived: true })] });
    const dialog = await panel();
    expect(within(dialog).getByRole('note')).toHaveTextContent('Proyecto archivado');
    expect(within(dialog).getByText(t.status.todo)).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(within(dialog).queryByRole('button', { name: t.detail.edit })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: t.detail.delete })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Cambiar estado/u })).not.toBeInTheDocument();
  });
});

describe('alta', () => {
  async function openCreate() {
    await userEvent.click(await screen.findByRole('button', { name: t.list.create }));
    return screen.findByRole('form', { name: t.create.title });
  }

  it('crea con los valores por defecto y un payload cerrado; avisa de no pegar credenciales', async () => {
    const { backend } = renderTasksPage(tasksPath());
    const form = await openCreate();
    expect(within(form).getByText(/No pegues contraseñas, tokens ni otras credenciales/u)).toBeInTheDocument();
    expect(within(form).getByLabelText(t.fields.description)).toHaveAccessibleDescription(t.hints.description);
    expect(within(form).getByRole('combobox', { name: t.fields.priority })).toHaveTextContent(t.priority.medium);
    expect(within(form).getByRole('combobox', { name: t.fields.type })).toHaveTextContent(t.type.feature);

    await userEvent.type(within(form).getByLabelText(t.fields.title), '  Nueva tarea  ');
    await userEvent.click(within(form).getByRole('button', { name: t.create.submit }));
    await waitFor(() => expect(requestsOf(backend, 'create')).toHaveLength(1));
    expect(requestsOf(backend, 'create')[0]?.body).toEqual({
      title: 'Nueva tarea',
      type: 'feature',
      priority: 'medium',
    });
    expect(await screen.findByText(t.create.success('WEB-101'))).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Nueva tarea' })).toBeInTheDocument();
  });

  it('envía asignado, fecha y estimación; nunca status, projectId, reporterId ni code', async () => {
    const { backend } = renderTasksPage(tasksPath());
    const form = await openCreate();
    await userEvent.type(within(form).getByLabelText(t.fields.title), 'Completa');
    await choose(t.fields.assignee, MEMBER.name);
    fireEvent.change(within(form).getByLabelText(t.fields.dueDate), { target: { value: '2027-03-01' } });
    await userEvent.type(within(form).getByLabelText(t.fields.estimate), '0');
    await userEvent.click(within(form).getByRole('button', { name: t.create.submit }));
    await waitFor(() => expect(requestsOf(backend, 'create')).toHaveLength(1));
    const body = requestsOf(backend, 'create')[0]?.body as Record<string, unknown>;
    expect(body).toEqual({
      title: 'Completa',
      type: 'feature',
      priority: 'medium',
      assigneeId: MEMBER.id,
      dueDate: '2027-03-01T00:00:00.000Z',
      estimate: 0,
    });
    for (const key of ['status', 'projectId', 'reporterId', 'code']) {
      expect(body).not.toHaveProperty(key);
    }
  });

  it('un 422 QUOTA_EXCEEDED tiene su propio mensaje', async () => {
    renderTasksPage(tasksPath(), { quotaReached: true });
    const form = await openCreate();
    await userEvent.type(within(form).getByLabelText(t.fields.title), 'Una más');
    await userEvent.click(within(form).getByRole('button', { name: t.create.submit }));
    expect(await within(form).findByRole('alert')).toHaveTextContent(t.errors.quotaExceeded);
  });

  it('un 422 ASSIGNEE_NOT_MEMBER se muestra en el campo', async () => {
    const { backend } = renderTasksPage(tasksPath());
    const form = await openCreate();
    await userEvent.type(within(form).getByLabelText(t.fields.title), 'Asignada');
    await choose(t.fields.assignee, AUTHOR.name);
    backend.state.projects[0]!.members = backend.state.projects[0]!.members.filter(
      (member) => member.user.id !== AUTHOR.id,
    );
    await userEvent.click(within(form).getByRole('button', { name: t.create.submit }));
    expect(await within(form).findByText(t.errors.assigneeNotMember)).toBeInTheDocument();
  });

  it('un 404 de proyecto (acceso perdido) muestra «no encontrado»', async () => {
    const { backend } = renderTasksPage(tasksPath());
    const form = await openCreate();
    backend.state.projects = [];
    await userEvent.type(within(form).getByLabelText(t.fields.title), 'Sin acceso');
    await userEvent.click(within(form).getByRole('button', { name: t.create.submit }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Proyecto no encontrado', hidden: true }),
    ).toBeInTheDocument();
  });

  it('PROJECT_ID de la ruta es el del alta', async () => {
    const { backend } = renderTasksPage(tasksPath());
    const form = await openCreate();
    await userEvent.type(within(form).getByLabelText(t.fields.title), 'Ruta');
    await userEvent.click(within(form).getByRole('button', { name: t.create.submit }));
    await waitFor(() => expect(requestsOf(backend, 'create')).toHaveLength(1));
    expect(new URL(requestsOf(backend, 'create')[0]?.url ?? '').pathname).toBe(`/api/v1/projects/${PROJECT_ID}/tasks`);
  });
});
