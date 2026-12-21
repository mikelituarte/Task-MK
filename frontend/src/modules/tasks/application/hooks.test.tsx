// Hooks del módulo tasks (plan-frontend F7, tarea 3) con el adaptador real y el backend falso de MSW:
// consultas, Kanban con «cargar más», la actualización optimista de `useChangeTaskStatus` con su
// rollback (422 y error de red) en la tabla y en el Kanban, y la caché tras crear, editar y eliminar.
import type { InfiniteData } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { Paginated } from '@/shared/domain';

import { boardFiltersOf, DEFAULT_TASK_FILTERS, type Task, type TaskStatus } from '../domain';
import { createTasksHarness } from '../infrastructure/__mocks__/tasksHarness';
import {
  createTasksServer,
  errorResponse,
  makeProject,
  makeTask,
  MEMBER,
  numberedTask,
  PROJECT_ID,
  requestsOf,
  searchOf,
  TASK_ID,
} from '../infrastructure/__mocks__/tasksServer';

import { useChangeTaskStatus, useCreateTask, useDeleteTask, useUpdateTask } from './mutations';
import { useBoardColumn, useTask, useTasks } from './queries';
import { taskKeys } from './taskKeys';
import { TASK_VIEW_STORAGE_KEY, useTaskViewStore } from './taskViewStore';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup(initial: Parameters<typeof createTasksServer>[0] = {}) {
  const backend = createTasksServer(initial);
  server.use(...backend.handlers);
  return { backend, ...createTasksHarness() };
}

// Respuesta que el test libera cuando quiere: así se ve el estado optimista antes de que llegue.
function deferred() {
  let release: (response: Response) => void = () => undefined;
  const promise = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

const BOARD = boardFiltersOf(DEFAULT_TASK_FILTERS);
type Board = InfiniteData<Paginated<Task>, number>;
type Harness = ReturnType<typeof setup>;

const tableTask = (harness: Harness) =>
  harness.queryClient
    .getQueryData<Paginated<Task>>(taskKeys.list(PROJECT_ID, DEFAULT_TASK_FILTERS))
    ?.data.find((task) => task.id === TASK_ID);
const column = (harness: Harness, status: TaskStatus) =>
  harness.queryClient.getQueryData<Board>(taskKeys.board(PROJECT_ID, status, BOARD));
const columnIds = (harness: Harness, status: TaskStatus) =>
  column(harness, status)?.pages.flatMap((page) => page.data.map((task) => task.id));
const columnTotal = (harness: Harness, status: TaskStatus) => column(harness, status)?.pages[0]?.meta.total;

// Monta la tabla, las columnas `todo` y `done` del Kanban y el hook de cambio de estado.
async function renderStatusScenario(harness: Harness) {
  const view = renderHook(
    () => ({
      table: useTasks(PROJECT_ID, DEFAULT_TASK_FILTERS),
      todo: useBoardColumn(PROJECT_ID, 'todo', BOARD),
      done: useBoardColumn(PROJECT_ID, 'done', BOARD),
      change: useChangeTaskStatus(PROJECT_ID),
    }),
    { wrapper: harness.Wrapper },
  );
  await waitFor(() => {
    expect(view.result.current.table.isSuccess && view.result.current.todo.isSuccess).toBe(true);
    expect(view.result.current.done.isSuccess).toBe(true);
  });
  return view;
}

describe('consultas', () => {
  it('useTasks pide la página con los filtros y useTask el detalle', async () => {
    const harness = setup();
    const { result } = renderHook(
      () => ({ list: useTasks(PROJECT_ID, DEFAULT_TASK_FILTERS), task: useTask(TASK_ID) }),
      {
        wrapper: harness.Wrapper,
      },
    );
    await waitFor(() => expect(result.current.list.data?.meta.total).toBe(1));
    await waitFor(() => expect(result.current.task.data?.code).toBe('WEB-1'));
  });

  it('useTasks propaga el 404 de proyecto', async () => {
    const harness = setup({ projects: [] });
    const { result } = renderHook(() => useTasks(PROJECT_ID, DEFAULT_TASK_FILTERS), { wrapper: harness.Wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ kind: 'notFound', code: 'PROJECT_NOT_FOUND' });
  });

  it('una columna pide status y pageSize=100 y «cargar más» avanza page', async () => {
    const tasks = Array.from({ length: 130 }, (_, index) => numberedTask(index + 1));
    const harness = setup({ tasks });
    const { result } = renderHook(() => useBoardColumn(PROJECT_ID, 'todo', BOARD), { wrapper: harness.Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.pages[0]?.data).toHaveLength(100);
    expect(result.current.hasNextPage).toBe(true);
    const firstSearch = searchOf(requestsOf(harness.backend, 'list')[0]);
    expect([firstSearch.get('status'), firstSearch.get('pageSize'), firstSearch.get('page')]).toEqual([
      'todo',
      '100',
      '1',
    ]);
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(result.current.data?.pages[1]?.data).toHaveLength(30);
    expect(result.current.hasNextPage).toBe(false);
  });
});

describe('useChangeTaskStatus: actualización optimista', () => {
  it('cambia la tabla y mueve la tarjeta en el Kanban al instante; al terminar invalida', async () => {
    const harness = setup();
    const pending = deferred();
    const view = await renderStatusScenario(harness);
    harness.backend.state.override.status = () => pending.promise;

    act(() => {
      view.result.current.change.mutate({ task: makeTaskFrom(harness), status: 'done' });
    });

    await waitFor(() => expect(tableTask(harness)?.status).toBe('done'));
    expect(columnIds(harness, 'todo')).toEqual([]);
    expect(columnTotal(harness, 'todo')).toBe(0);
    expect(columnIds(harness, 'done')).toEqual([TASK_ID]);
    expect(columnTotal(harness, 'done')).toBe(1);

    const listCallsBefore = harness.backend.state.calls.list;
    pending.release(HttpResponse.json({ ...makeTask(), status: 'done' }));
    await waitFor(() => expect(view.result.current.change.isSuccess).toBe(true));
    // Invalidación al terminar: la tabla y las dos columnas se vuelven a pedir.
    await waitFor(() => expect(harness.backend.state.calls.list).toBeGreaterThanOrEqual(listCallsBefore + 3));
  });

  it.each([
    ['un 422 PROJECT_ARCHIVED', () => errorResponse(422, 'PROJECT_ARCHIVED')],
    ['un error de red', () => HttpResponse.error()],
  ])('hace rollback en la tabla y en el Kanban ante %s', async (_name, failure) => {
    const harness = setup();
    const pending = deferred();
    const view = await renderStatusScenario(harness);
    harness.backend.state.override.status = () => pending.promise;
    // Tras el rollback, la invalidación no debe traer otro estado.
    harness.backend.state.override.list = undefined;

    act(() => {
      view.result.current.change.mutate({ task: makeTaskFrom(harness), status: 'in_review' });
    });
    await waitFor(() => expect(tableTask(harness)?.status).toBe('in_review'));
    expect(columnIds(harness, 'todo')).toEqual([]);

    pending.release(failure());
    await waitFor(() => expect(view.result.current.change.isError).toBe(true));
    expect(tableTask(harness)?.status).toBe('todo');
    expect(columnIds(harness, 'todo')).toEqual([TASK_ID]);
    expect(columnTotal(harness, 'todo')).toBe(1);
    expect(columnIds(harness, 'done')).toEqual([]);
  });

  it('un 422 PROJECT_ARCHIVED invalida además el proyecto', async () => {
    const harness = setup();
    const view = await renderStatusScenario(harness);
    harness.queryClient.setQueryData(['projects', 'detail', PROJECT_ID], { id: PROJECT_ID });
    harness.backend.state.override.status = () => errorResponse(422, 'PROJECT_ARCHIVED');
    await act(() =>
      view.result.current.change.mutateAsync({ task: makeTaskFrom(harness), status: 'done' }).catch(() => undefined),
    );
    expect(harness.queryClient.getQueryState(['projects', 'detail', PROJECT_ID])?.isInvalidated).toBe(true);
  });

  it('con un filtro de estado en la tabla, la fila se queda con el estado nuevo hasta la invalidación', async () => {
    const harness = setup();
    const filters = { ...DEFAULT_TASK_FILTERS, status: 'todo' as const };
    const pending = deferred();
    const { result } = renderHook(
      () => ({ table: useTasks(PROJECT_ID, filters), change: useChangeTaskStatus(PROJECT_ID) }),
      {
        wrapper: harness.Wrapper,
      },
    );
    await waitFor(() => expect(result.current.table.isSuccess).toBe(true));
    harness.backend.state.override.status = () => pending.promise;
    act(() => {
      result.current.change.mutate({ task: result.current.table.data!.data[0]!, status: 'done' });
    });
    await waitFor(() => expect(result.current.table.data?.data[0]?.status).toBe('done'));
    expect(result.current.table.data?.meta.total).toBe(1);
    pending.release(HttpResponse.json({ ...makeTask(), status: 'done' }));
    harness.backend.state.override.status = undefined;
    harness.backend.state.tasks[0]!.status = 'done';
    await waitFor(() => expect(result.current.table.data?.data).toEqual([]));
  });
});

// La tarea tal y como está en la caché de la tabla.
function makeTaskFrom(harness: Harness): Task {
  const task = tableTask(harness);
  if (!task) {
    throw new Error('la tabla no tiene la tarea');
  }
  return task;
}

describe('crear, editar y eliminar', () => {
  it('crear escribe el detalle e invalida las listas', async () => {
    const harness = setup();
    const { result } = renderHook(
      () => ({ list: useTasks(PROJECT_ID, DEFAULT_TASK_FILTERS), create: useCreateTask(PROJECT_ID) }),
      {
        wrapper: harness.Wrapper,
      },
    );
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    let created: Task | undefined;
    await act(async () => {
      created = await result.current.create.mutateAsync({ title: 'Nueva', type: 'bug' });
    });
    expect(harness.queryClient.getQueryData(taskKeys.detail(created?.id ?? ''))).toEqual(created);
    await waitFor(() => expect(result.current.list.data?.meta.total).toBe(2));
  });

  it('editar escribe el detalle; un 404 TASK_NOT_FOUND invalida el detalle y las listas', async () => {
    const harness = setup();
    const { result } = renderHook(
      () => ({
        task: useTask(TASK_ID),
        list: useTasks(PROJECT_ID, DEFAULT_TASK_FILTERS),
        update: useUpdateTask(PROJECT_ID, TASK_ID),
      }),
      { wrapper: harness.Wrapper },
    );
    await waitFor(() => expect(result.current.task.isSuccess && result.current.list.isSuccess).toBe(true));
    await act(() => result.current.update.mutateAsync({ title: 'Cambiado' }));
    await waitFor(() => expect(result.current.task.data?.title).toBe('Cambiado'));

    harness.backend.state.tasks = [];
    await act(() => result.current.update.mutateAsync({ title: 'Otra vez' }).catch(() => undefined));
    await waitFor(() => expect(result.current.update.error).toMatchObject({ code: 'TASK_NOT_FOUND' }));
    await waitFor(() => expect(result.current.task.isError).toBe(true));
    await waitFor(() => expect(result.current.list.data?.meta.total).toBe(0));
  });

  it.each([
    [
      '400 con details',
      () => errorResponse(400, 'VALIDATION_ERROR', { details: [{ field: 'title', message: 'corto' }] }),
      'validation',
    ],
    ['422 ASSIGNEE_NOT_MEMBER', () => errorResponse(422, 'ASSIGNEE_NOT_MEMBER'), 'business'],
    ['422 QUOTA_EXCEEDED', () => errorResponse(422, 'QUOTA_EXCEEDED'), 'business'],
    ['403 FORBIDDEN', () => errorResponse(403, 'FORBIDDEN'), 'forbidden'],
  ])('crear propaga %s', async (_name, response, kind) => {
    const harness = setup();
    harness.backend.state.override.create = response;
    const { result } = renderHook(() => useCreateTask(PROJECT_ID), { wrapper: harness.Wrapper });
    await act(() => result.current.mutateAsync({ title: 'Tarea', type: 'bug' }).catch(() => undefined));
    await waitFor(() => expect(result.current.error).toMatchObject({ kind }));
  });

  it('eliminar llama a onDeleted antes de quitar el detalle; un 403 invalida el proyecto', async () => {
    const harness = setup();
    const order: string[] = [];
    const { result } = renderHook(
      () => ({
        task: useTask(TASK_ID),
        remove: useDeleteTask(PROJECT_ID, TASK_ID, {
          onDeleted: () => {
            order.push(`onDeleted:${String(harness.queryClient.getQueryData(taskKeys.detail(TASK_ID)) !== undefined)}`);
          },
        }),
      }),
      { wrapper: harness.Wrapper },
    );
    await waitFor(() => expect(result.current.task.isSuccess).toBe(true));
    await act(() => result.current.remove.mutateAsync());
    expect(order).toEqual(['onDeleted:true']);
    expect(harness.queryClient.getQueryData(taskKeys.detail(TASK_ID))).toBeUndefined();

    const member = setup({ actor: MEMBER, tasks: [makeTask()] });
    member.queryClient.setQueryData(['projects', 'detail', PROJECT_ID], { id: PROJECT_ID });
    const memberView = renderHook(() => useDeleteTask(PROJECT_ID, TASK_ID), { wrapper: member.Wrapper });
    await act(() => memberView.result.current.mutateAsync().catch(() => undefined));
    await waitFor(() =>
      expect(memberView.result.current.error).toMatchObject({ kind: 'forbidden', code: 'FORBIDDEN' }),
    );
    expect(member.queryClient.getQueryState(['projects', 'detail', PROJECT_ID])?.isInvalidated).toBe(true);
  });

  it('en un proyecto archivado las escrituras dan 422 PROJECT_ARCHIVED', async () => {
    const harness = setup({ projects: [makeProject({ archived: true })] });
    const { result } = renderHook(() => useUpdateTask(PROJECT_ID, TASK_ID), { wrapper: harness.Wrapper });
    await act(() => result.current.mutateAsync({ title: 'Cambio' }).catch(() => undefined));
    await waitFor(() => expect(result.current.error).toMatchObject({ code: 'PROJECT_ARCHIVED' }));
  });
});

describe('taskViewStore', () => {
  it('persiste solo la vista y descarta un valor manipulado', async () => {
    useTaskViewStore.getState().setView('kanban');
    const storage = useTaskViewStore.persist.getOptions().storage;
    const stored = await storage?.getItem(TASK_VIEW_STORAGE_KEY);
    expect(stored?.state).toEqual({ view: 'kanban' });

    await storage?.setItem(TASK_VIEW_STORAGE_KEY, {
      state: { view: 'grid' } as unknown as { view: 'table' },
      version: 1,
    });
    await useTaskViewStore.persist.rehydrate();
    expect(useTaskViewStore.getState().view).toBe('kanban');
    useTaskViewStore.getState().setView('table');
  });
});
