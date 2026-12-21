// Listado de tareas (plan-frontend F7, tareas 4 y 5): tabla, filtros en la URL (D-02) con descarte de
// valores inválidos sin 400 (REQ-Z08), Kanban con «cargar más» (D-17), proyecto archivado y errores.
// Con el adaptador real y el backend falso de MSW.
import { configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AuthProvider, createAuthDependencies } from '@/modules/auth';
import { createProjectsDependencies, ProjectsProvider } from '@/modules/projects';
import { Toaster } from '@/shared/ui/sonner';

import type { TaskView } from '../../application';
import {
  lastListSearch,
  listSearches,
  renderTasksScenario,
  stubPointerApis,
  tasksPath,
  type TasksBackend,
  type WithModules,
} from '../../infrastructure/__mocks__/tasksHarness';
import {
  createTasksServer,
  FORMER_ID,
  makeProject,
  makeTask,
  MEMBER,
  numberedTask,
  OWNER,
  TASK_ID,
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
afterEach(() => server.resetHandlers());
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
const table = () => screen.findByRole('table', { name: t.list.caption });
const combobox = (name: string) => screen.getByRole('combobox', { name });

async function choose(label: string, option: string) {
  await userEvent.click(combobox(label));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

// Ninguna petición del listado recibió un 400: todas llegaron con valores válidos.
function expectNoValidationErrors(backend: TasksBackend) {
  for (const search of listSearches(backend)) {
    for (const key of search.keys()) {
      expect(search.getAll(key)).toHaveLength(1);
      expect(['status', 'priority', 'type', 'assigneeId', 'q', 'sort', 'page', 'pageSize']).toContain(key);
    }
  }
}

describe('tabla', () => {
  it('muestra las tareas con código, enlace, estado, nombres y fecha en UTC', async () => {
    renderTasksPage(tasksPath());
    const rows = within(await table()).getAllByRole('row');
    expect(rows).toHaveLength(2);
    const row = rows[1] as HTMLElement;
    expect(within(row).getByText('WEB-1')).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'Revisar el formulario de alta' })).toHaveAttribute(
      'href',
      tasksPath(`/${TASK_ID}`),
    );
    expect(within(row).getByRole('button', { name: t.statusMenu.trigger('WEB-1', t.status.todo) })).toBeInTheDocument();
    expect(within(row).getByText(MEMBER.name)).toBeInTheDocument();
    expect(within(row).getByText('1 mar 2027')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t.list.create })).toBeInTheDocument();
  });

  it('una tarea asignada a un antiguo miembro muestra «Antiguo miembro» (D-19)', async () => {
    renderTasksPage(tasksPath(), { tasks: [makeTask({ assigneeId: FORMER_ID })] });
    expect(within(await table()).getByText(t.formerMember)).toBeInTheDocument();
  });

  it('sin tareas muestra el estado vacío; con filtros sin resultados, otro mensaje', async () => {
    renderTasksPage(tasksPath(), { tasks: [] });
    expect(await screen.findByText(t.list.emptyTitle)).toBeInTheDocument();
  });

  it('con filtros sin resultados lo indica', async () => {
    renderTasksPage(tasksPath('?status=done'));
    expect(await screen.findByText(t.list.noMatchesTitle)).toBeInTheDocument();
  });

  it('un proyecto inexistente o sin acceso muestra «no encontrado» sin pedir tareas', async () => {
    const { backend } = renderTasksPage(tasksPath(), { projects: [] });
    expect(await screen.findByRole('heading', { level: 1, name: 'Proyecto no encontrado' })).toBeInTheDocument();
    expect(backend.state.calls.list).toBe(0);
  });

  it('un error del listado se muestra con reintento', async () => {
    const { backend } = renderTasksPage(tasksPath());
    // Una respuesta que incumple el contrato no se reintenta sola.
    backend.state.override.list = () => HttpResponse.json({ data: 'x' });
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });
});

describe('filtros en la URL', () => {
  it('la URL con filtros reproduce la vista al recargar', async () => {
    const search = `?status=in_review&priority=high&type=bug&assigneeId=${MEMBER.id}&q=login&sort=-dueDate&pageSize=50`;
    for (let load = 0; load < 2; load += 1) {
      const { backend, view } = renderTasksPage(tasksPath(search), {
        tasks: [makeTask({ status: 'in_review', priority: 'high', type: 'bug', title: 'Arreglar login' })],
      });
      expect(within(await table()).getByText('Arreglar login')).toBeInTheDocument();
      expect(Object.fromEntries(lastListSearch(backend))).toEqual({
        status: 'in_review',
        priority: 'high',
        type: 'bug',
        assigneeId: MEMBER.id,
        q: 'login',
        sort: '-dueDate',
        page: '1',
        pageSize: '50',
      });
      expect(combobox(t.filters.status)).toHaveTextContent(t.status.in_review);
      expect(combobox(t.filters.priority)).toHaveTextContent(t.priority.high);
      expect(combobox(t.filters.type)).toHaveTextContent(t.type.bug);
      expect(combobox(t.filters.assignee)).toHaveTextContent(MEMBER.name);
      expect(combobox(t.filters.sort)).toHaveTextContent(t.sort['-dueDate']);
      expect(screen.getByRole('searchbox', { name: t.filters.search })).toHaveValue('login');
      view.unmount();
    }
  });

  it.each([
    ['estado desconocido', '?status=archived', 'status', null],
    ['filtro repetido', '?status=todo&status=done', 'status', null],
    ['page=0', '?page=0', 'page', '1'],
    ['page=1001', '?page=1001', 'page', '1'],
    ['pageSize=101', '?pageSize=101', 'pageSize', '20'],
    ['sort fuera de la lista', '?sort=title', 'sort', '-createdAt'],
    ['q de 101 caracteres', `?q=${'a'.repeat(101)}`, 'q', null],
    ['q vacío', '?q=', 'q', null],
    ['q de solo espacios', '?q=%20%20', 'q', null],
    ['assigneeId mal formado', '?assigneeId=zzz', 'assigneeId', null],
    ['clave desconocida', '?foo=bar&status%5B%24ne%5D=todo', 'foo', null],
  ])('descarta %s: la petición no lo incluye y no hay 400', async (_name, search, key, sent) => {
    const { backend } = renderTasksPage(tasksPath(search));
    expect(within(await table()).getByText('WEB-1')).toBeInTheDocument();
    expect(lastListSearch(backend).get(key)).toBe(sent);
    expectNoValidationErrors(backend);
  });

  it('cambiar un filtro lo lleva a la URL y vuelve a la página 1', async () => {
    const tasks = Array.from({ length: 45 }, (_, index) => numberedTask(index + 1));
    const { backend, router } = renderTasksPage(tasksPath('?page=2'), { tasks });
    await table();
    expect(lastListSearch(backend).get('page')).toBe('2');

    await choose(t.filters.priority, t.priority.medium);
    await waitFor(() => expect(router.state.location.search).toBe('?priority=medium'));
    await waitFor(() => expect(lastListSearch(backend).get('priority')).toBe('medium'));
    expect(lastListSearch(backend).get('page')).toBe('1');

    await choose(t.filters.sort, t.sort.dueDate);
    await waitFor(() => expect(router.state.location.search).toBe('?priority=medium&sort=dueDate'));
    // La navegación del data router se pinta en una transición: se espera a verla en la UI.
    await waitFor(() => expect(combobox(t.filters.sort)).toHaveTextContent(t.sort.dueDate));

    await userEvent.click(screen.getByRole('button', { name: t.filters.clear }));
    await waitFor(() => expect(router.state.location.search).toBe('?sort=dueDate'));
  });

  it('la búsqueda espera a dejar de escribir, se recorta y vacía se quita de la URL', async () => {
    const { backend, router } = renderTasksPage(tasksPath());
    await table();
    const calls = backend.state.calls.list;
    const input = screen.getByRole('searchbox', { name: t.filters.search });
    await userEvent.type(input, '  formulario ');
    // Una sola consulta tras la espera, no una por tecla.
    await waitFor(() => expect(router.state.location.search).toBe('?q=formulario'));
    await waitFor(() => expect(lastListSearch(backend).get('q')).toBe('formulario'));
    expect(backend.state.calls.list).toBe(calls + 1);
    // El campo conserva lo escrito, con sus espacios.
    expect(input).toHaveValue('  formulario ');

    await userEvent.clear(input);
    await userEvent.type(input, '   ');
    await waitFor(() => expect(router.state.location.search).toBe(''));
    // Nunca se ha enviado `q` vacío ni sin recortar.
    expect(listSearches(backend).every((search) => !search.has('q') || search.get('q') === 'formulario')).toBe(true);
  });

  it('la paginación y el tamaño de página van en la URL', async () => {
    const tasks = Array.from({ length: 45 }, (_, index) => numberedTask(index + 1));
    const { backend, router } = renderTasksPage(tasksPath(), { tasks });
    await table();
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await waitFor(() => expect(router.state.location.search).toBe('?page=2'));
    await waitFor(() => expect(lastListSearch(backend).get('page')).toBe('2'));

    await choose(t.list.pageSize, '50');
    await waitFor(() => expect(router.state.location.search).toBe('?pageSize=50'));
    await waitFor(async () => expect(within(await table()).getAllByRole('row')).toHaveLength(46));
  });

  it('una página fuera de rango se sustituye por la última con datos', async () => {
    const tasks = Array.from({ length: 25 }, (_, index) => numberedTask(index + 1));
    const { router } = renderTasksPage(tasksPath('?page=9'), { tasks });
    await waitFor(() => expect(router.state.location.search).toBe('?page=2'));
    await waitFor(async () => expect(within(await table()).getAllByRole('row')).toHaveLength(6));
  });
});

describe('Kanban', () => {
  it('pide una columna por estado con pageSize=100 y aplica los demás filtros', async () => {
    const { backend } = renderTasksPage(tasksPath('?type=feature&page=3'), {}, { view: 'kanban' });
    const todo = await screen.findByRole('region', { name: `${t.status.todo} (1)` });
    expect(within(todo).getByText('WEB-1')).toBeInTheDocument();
    await waitFor(() => expect(listSearches(backend)).toHaveLength(5));
    const statuses = listSearches(backend).map((search) => search.get('status'));
    expect(statuses.sort()).toEqual(['blocked', 'done', 'in_progress', 'in_review', 'todo']);
    for (const search of listSearches(backend)) {
      expect(search.get('pageSize')).toBe('100');
      expect(search.get('page')).toBe('1');
      expect(search.get('type')).toBe('feature');
    }
  });

  it('con filtro de estado solo muestra esa columna', async () => {
    const { backend } = renderTasksPage(tasksPath('?status=todo'), {}, { view: 'kanban' });
    expect(await screen.findByRole('region', { name: `${t.status.todo} (1)` })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: new RegExp(t.status.done, 'u') })).not.toBeInTheDocument();
    expect(listSearches(backend)).toHaveLength(1);
  });

  it('«cargar más» avanza page en su columna', async () => {
    const tasks = Array.from({ length: 130 }, (_, index) => numberedTask(index + 1));
    const { backend } = renderTasksPage(tasksPath(), { tasks }, { view: 'kanban' });
    const todo = await screen.findByRole('region', { name: `${t.status.todo} (130)` });
    await waitFor(() => expect(within(todo).getAllByRole('listitem')).toHaveLength(100));
    await userEvent.click(within(todo).getByRole('button', { name: t.board.loadMoreIn(t.status.todo) }));
    await waitFor(() => expect(within(todo).getAllByRole('listitem')).toHaveLength(130));
    expect(lastListSearch(backend).get('page')).toBe('2');
    expect(within(todo).queryByRole('button', { name: t.board.loadMoreIn(t.status.todo) })).not.toBeInTheDocument();
  });

  it('cambiar de vista se recuerda y quita page de la URL', async () => {
    const { router } = renderTasksPage(tasksPath('?page=2&priority=medium'));
    await screen.findByRole('button', { name: t.view.kanban });
    await userEvent.click(screen.getByRole('button', { name: t.view.kanban }));
    expect(await screen.findByRole('region', { name: t.board.label })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe('?priority=medium'));
    expect(screen.getByRole('button', { name: t.view.kanban })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('proyecto archivado y permisos', () => {
  it('en un proyecto archivado no hay ninguna acción de escritura', async () => {
    renderTasksPage(tasksPath(), { projects: [makeProject({ archived: true })] });
    const rows = within(await table()).getAllByRole('row');
    expect(screen.getByRole('note')).toHaveTextContent('Proyecto archivado');
    expect(screen.queryByRole('button', { name: t.list.create })).not.toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).queryByRole('button')).not.toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText(t.status.todo)).toBeInTheDocument();
  });

  it('en el Kanban de un archivado tampoco hay cambio de estado', async () => {
    renderTasksPage(tasksPath(), { projects: [makeProject({ archived: true })] }, { view: 'kanban' });
    const todo = await screen.findByRole('region', { name: `${t.status.todo} (1)` });
    expect(within(todo).queryByRole('button')).not.toBeInTheDocument();
  });

  it('un member puede crear y cambiar estados', async () => {
    renderTasksPage(tasksPath(), { actor: MEMBER });
    await table();
    expect(screen.getByRole('button', { name: t.list.create })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t.statusMenu.trigger('WEB-1', t.status.todo) })).toBeInTheDocument();
  });

  it('el owner ve el aviso de archivado con la indicación de desarchivar', async () => {
    renderTasksPage(tasksPath(), { actor: OWNER, projects: [makeProject({ archived: true })] });
    await table();
    expect(screen.getByRole('note')).toHaveTextContent('Desarchívalo');
  });
});
