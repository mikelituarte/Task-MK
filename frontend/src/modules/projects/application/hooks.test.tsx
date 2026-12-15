// Hooks de projects (plan-frontend F5, tarea 3) con el adaptador real, MSW y el repositorio inyectado
// por Context: consultas, escritura del proyecto devuelto, invalidación de listas y de errores
// «desfasados» (404, 403, 422 `PROJECT_ARCHIVED`).
import { act, renderHook, waitFor } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AppError } from '@/shared/domain';

import { createProjectsHarness } from '../infrastructure/__mocks__/projectsHarness';
import {
  createProjectsServer,
  errorResponse,
  makeProject,
  MEMBER,
  PROJECT_ID,
  UNKNOWN_ID,
} from '../infrastructure/__mocks__/projectsServer';

import { useArchiveProject, useCreateProject, useUnarchiveProject, useUpdateProject } from './mutations';
import { projectKeys } from './projectKeys';
import { PROJECTS_PAGE_SIZE, useProject, useProjects } from './queries';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup<Result>(hook: () => Result, initial: Parameters<typeof createProjectsServer>[0] = {}) {
  const backend = createProjectsServer(initial);
  server.use(...backend.handlers);
  const harness = createProjectsHarness();
  const rendered = renderHook(hook, { wrapper: harness.Wrapper });
  return { ...harness, backend, result: rendered.result };
}

async function failure(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => {
      throw new Error('se esperaba un error');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

const isInvalidated = (harness: ReturnType<typeof setup>, key: readonly unknown[]) =>
  harness.queryClient.getQueryState(key)?.isInvalidated ?? false;

describe('useProjects', () => {
  it('pide la página indicada con el tamaño fijo', async () => {
    const { backend, result } = setup(() => useProjects(2));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const url = new URL(backend.state.requests.at(-1)?.url ?? '');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('pageSize')).toBe(String(PROJECTS_PAGE_SIZE));
  });
});

describe('useProject', () => {
  it('carga el detalle con la clave del proyecto', async () => {
    const { queryClient, result } = setup(() => useProject(PROJECT_ID));
    await waitFor(() => expect(result.current.data?.key).toBe('WEB'));
    expect(queryClient.getQueryData(projectKeys.detail(PROJECT_ID))).toEqual(result.current.data);
  });

  it('un 404 no se reintenta y da notFound', async () => {
    const { backend, result } = setup(() => useProject(UNKNOWN_ID));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ kind: 'notFound' });
    expect(backend.state.calls.get).toBe(1);
  });
});

describe('useCreateProject', () => {
  it('escribe el proyecto en su detalle e invalida las listas', async () => {
    const harness = setup(() => useCreateProject(), { projects: [] });
    harness.queryClient.setQueryData(projectKeys.list(1, PROJECTS_PAGE_SIZE), { data: [], meta: {} });

    const project = await act(() => harness.result.current.mutateAsync({ key: 'APP', name: 'Aplicación' }));

    expect(harness.queryClient.getQueryData(projectKeys.detail(project.id))).toEqual(project);
    expect(isInvalidated(harness, projectKeys.list(1, PROJECTS_PAGE_SIZE))).toBe(true);
  });

  it.each([
    ['409', { projects: [makeProject({ key: 'APP' })] }, 'PROJECT_KEY_TAKEN'],
    ['422', { quotaReached: true }, 'QUOTA_EXCEEDED'],
  ] as [string, Parameters<typeof createProjectsServer>[0], string][])(
    'un %s rechaza con su código',
    async (_status, initial, code) => {
      const { result } = setup(() => useCreateProject(), initial);
      const error = await failure(result.current.mutateAsync({ key: 'APP', name: 'Aplicación' }));
      expect(error.code).toBe(code);
    },
  );
});

describe('useUpdateProject', () => {
  it('escribe el proyecto devuelto en el detalle e invalida las listas', async () => {
    const harness = setup(() => useUpdateProject(PROJECT_ID));
    harness.queryClient.setQueryData(projectKeys.list(1, PROJECTS_PAGE_SIZE), { data: [], meta: {} });

    await act(() => harness.result.current.mutateAsync({ name: 'Nombre nuevo' }));

    expect(harness.queryClient.getQueryData(projectKeys.detail(PROJECT_ID))).toMatchObject({ name: 'Nombre nuevo' });
    expect(isInvalidated(harness, projectKeys.list(1, PROJECTS_PAGE_SIZE))).toBe(true);
  });

  it('un 422 PROJECT_ARCHIVED invalida el detalle y las listas', async () => {
    const harness = setup(() => useUpdateProject(PROJECT_ID), { projects: [makeProject({ archived: true })] });
    harness.queryClient.setQueryData(projectKeys.detail(PROJECT_ID), makeProject());
    harness.queryClient.setQueryData(projectKeys.list(1, PROJECTS_PAGE_SIZE), { data: [], meta: {} });

    const error = await failure(harness.result.current.mutateAsync({ name: 'Nombre nuevo' }));

    expect(error.code).toBe('PROJECT_ARCHIVED');
    await waitFor(() => expect(isInvalidated(harness, projectKeys.detail(PROJECT_ID))).toBe(true));
    expect(isInvalidated(harness, projectKeys.list(1, PROJECTS_PAGE_SIZE))).toBe(true);
  });

  it('un 403 FORBIDDEN invalida el detalle (el rol puede haber cambiado), no las listas', async () => {
    const harness = setup(() => useUpdateProject(PROJECT_ID), { actor: MEMBER });
    harness.queryClient.setQueryData(projectKeys.detail(PROJECT_ID), makeProject());
    harness.queryClient.setQueryData(projectKeys.list(1, PROJECTS_PAGE_SIZE), { data: [], meta: {} });

    const error = await failure(harness.result.current.mutateAsync({ name: 'Nombre nuevo' }));

    expect(error.kind).toBe('forbidden');
    await waitFor(() => expect(isInvalidated(harness, projectKeys.detail(PROJECT_ID))).toBe(true));
    expect(isInvalidated(harness, projectKeys.list(1, PROJECTS_PAGE_SIZE))).toBe(false);
  });

  it('un 404 invalida el detalle', async () => {
    const harness = setup(() => useUpdateProject(PROJECT_ID), { projects: [] });
    harness.queryClient.setQueryData(projectKeys.detail(PROJECT_ID), makeProject());

    expect((await failure(harness.result.current.mutateAsync({ name: 'Nombre nuevo' }))).kind).toBe('notFound');
    await waitFor(() => expect(isInvalidated(harness, projectKeys.detail(PROJECT_ID))).toBe(true));
  });

  it('un 400 no invalida nada', async () => {
    const harness = setup(() => useUpdateProject(PROJECT_ID));
    harness.backend.state.override.update = () =>
      errorResponse(400, 'VALIDATION_ERROR', { details: [{ field: 'name', message: 'x' }] });
    harness.queryClient.setQueryData(projectKeys.detail(PROJECT_ID), makeProject());

    expect((await failure(harness.result.current.mutateAsync({ name: 'Nombre nuevo' }))).kind).toBe('validation');
    expect(isInvalidated(harness, projectKeys.detail(PROJECT_ID))).toBe(false);
  });
});

describe('useArchiveProject y useUnarchiveProject', () => {
  it('archivan y desarchivan, escribiendo el detalle', async () => {
    const harness = setup(() => ({
      archive: useArchiveProject(PROJECT_ID),
      unarchive: useUnarchiveProject(PROJECT_ID),
    }));

    await act(() => harness.result.current.archive.mutateAsync());
    expect(harness.queryClient.getQueryData(projectKeys.detail(PROJECT_ID))).toMatchObject({ archived: true });

    await act(() => harness.result.current.unarchive.mutateAsync());
    expect(harness.queryClient.getQueryData(projectKeys.detail(PROJECT_ID))).toMatchObject({ archived: false });
  });

  it('un 403 de un member invalida el detalle', async () => {
    const harness = setup(() => useArchiveProject(PROJECT_ID), { actor: MEMBER });
    harness.queryClient.setQueryData(projectKeys.detail(PROJECT_ID), makeProject());

    expect((await failure(harness.result.current.mutateAsync())).kind).toBe('forbidden');
    await waitFor(() => expect(isInvalidated(harness, projectKeys.detail(PROJECT_ID))).toBe(true));
  });
});
