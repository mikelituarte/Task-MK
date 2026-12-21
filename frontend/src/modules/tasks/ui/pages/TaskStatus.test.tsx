// Cambio de estado desde la tabla, el Kanban y el panel (plan-frontend F7): el mismo `StatusMenu` y
// el mismo `useChangeTaskStatus`, con cambio inmediato, rollback ante un 422 y ante un error de red,
// y un cambio hecho solo con teclado.
import { configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { toast } from 'sonner';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AuthProvider, createAuthDependencies } from '@/modules/auth';
import { createProjectsDependencies, ProjectsProvider } from '@/modules/projects';
import { Toaster } from '@/shared/ui/sonner';

import type { TaskView } from '../../application';
import {
  renderTasksScenario,
  stubPointerApis,
  taskPath,
  tasksPath,
  type TasksBackend,
  type WithModules,
} from '../../infrastructure/__mocks__/tasksHarness';
import { createTasksServer, errorResponse, requestsOf, TASK_ID } from '../../infrastructure/__mocks__/tasksServer';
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
  // El store de sonner es global: un aviso de un test no debe verse en el siguiente.
  toast.dismiss();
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
const trigger = (status: keyof typeof t.status) =>
  screen.findByRole('button', { name: t.statusMenu.trigger('WEB-1', t.status[status]) });
const column = (status: keyof typeof t.status, total: number) =>
  screen.findByRole('region', { name: t.board.column(t.status[status], total) });

// Respuesta que el test libera cuando quiere: así se ve el estado optimista antes de que llegue.
function holdStatus(backend: TasksBackend) {
  let release: (response: Response) => void = () => undefined;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  backend.state.override.status = () => pending;
  return (response: Response) => release(response);
}

async function pickStatus(from: keyof typeof t.status, to: keyof typeof t.status) {
  await userEvent.click(await trigger(from));
  await userEvent.click(await screen.findByRole('menuitem', { name: t.status[to] }));
}

const failures = [
  ['un 422 PROJECT_ARCHIVED', () => errorResponse(422, 'PROJECT_ARCHIVED'), t.errors.archived],
  ['un error de red', () => HttpResponse.error(), 'No se ha podido conectar con el servidor.'],
] as const;

describe('tabla', () => {
  it('cambia al instante y se confirma con la respuesta', async () => {
    const { backend } = renderTasksPage(tasksPath());
    const release = holdStatus(backend);
    await pickStatus('todo', 'in_progress');
    expect(await trigger('in_progress')).toBeInTheDocument();
    expect(requestsOf(backend, 'status')[0]?.body).toEqual({ status: 'in_progress' });

    backend.state.override.status = undefined;
    backend.state.tasks[0]!.status = 'in_progress';
    release(HttpResponse.json({ ...backend.state.tasks[0] }));
    expect(await trigger('in_progress')).toBeInTheDocument();
  });

  it.each(failures)('vuelve al estado anterior ante %s y lo avisa', async (_name, failure, message) => {
    const { backend } = renderTasksPage(tasksPath());
    const release = holdStatus(backend);
    await pickStatus('todo', 'done');
    expect(await trigger('done')).toBeInTheDocument();

    release(failure());
    expect(await trigger('todo')).toBeInTheDocument();
    expect(await screen.findAllByText(new RegExp(message.slice(0, 30), 'u'))).not.toHaveLength(0);
  });

  it('el estado actual aparece desactivado y no lanza petición', async () => {
    const { backend } = renderTasksPage(tasksPath());
    await userEvent.click(await trigger('todo'));
    const current = await screen.findByRole('menuitem', { name: new RegExp(t.status.todo, 'u') });
    expect(current).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(current);
    expect(backend.state.calls.status).toBe(0);
  });
});

describe('Kanban', () => {
  it('la tarjeta pasa a la columna de destino al instante', async () => {
    const { backend } = renderTasksPage(tasksPath(), {}, { view: 'kanban' });
    await column('todo', 1);
    const release = holdStatus(backend);
    await pickStatus('todo', 'in_review');

    const target = await column('in_review', 1);
    expect(within(target).getByText('WEB-1')).toBeInTheDocument();
    expect(within(await column('todo', 0)).queryByText('WEB-1')).not.toBeInTheDocument();
    release(HttpResponse.json({ ...backend.state.tasks[0], status: 'in_review' }));
  });

  it.each(failures)('la tarjeta vuelve a su columna ante %s', async (_name, failure, message) => {
    const { backend } = renderTasksPage(tasksPath(), {}, { view: 'kanban' });
    await column('todo', 1);
    const release = holdStatus(backend);
    await pickStatus('todo', 'blocked');
    expect(within(await column('blocked', 1)).getByText('WEB-1')).toBeInTheDocument();

    release(failure());
    expect(within(await column('todo', 1)).getByText('WEB-1')).toBeInTheDocument();
    expect(within(await column('blocked', 0)).queryByText('WEB-1')).not.toBeInTheDocument();
    expect(await screen.findAllByText(new RegExp(message.slice(0, 30), 'u'))).not.toHaveLength(0);
  });

  it('cambia el estado de una tarjeta solo con el teclado', async () => {
    const { backend } = renderTasksPage(tasksPath(), {}, { view: 'kanban' });
    await column('todo', 1);
    const button = await trigger('todo');
    button.focus();
    expect(button).toHaveFocus();
    // Intro abre el menú; el foco va al primer estado activo (el actual está desactivado).
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('menuitem', { name: t.status.in_progress })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: t.status.in_review })).toHaveFocus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => expect(requestsOf(backend, 'status')[0]?.body).toEqual({ status: 'in_review' }));
    expect(within(await column('in_review', 1)).getByText('WEB-1')).toBeInTheDocument();
  });
});

describe('panel', () => {
  it('usa el mismo menú y actualiza la lista de detrás', async () => {
    const { backend } = renderTasksPage(taskPath(TASK_ID));
    const panel = await screen.findByRole('dialog', { name: 'Revisar el formulario de alta' });
    await userEvent.click(within(panel).getByRole('button', { name: t.statusMenu.trigger('WEB-1', t.status.todo) }));
    await userEvent.click(await screen.findByRole('menuitem', { name: t.status.done }));
    await waitFor(() => expect(requestsOf(backend, 'status')).toHaveLength(1));
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: t.statusMenu.trigger('WEB-1', t.status.done), hidden: true }),
      ).toHaveLength(2),
    );
  });
});
