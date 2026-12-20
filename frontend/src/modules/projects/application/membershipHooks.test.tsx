// Hooks de invitaciones y miembros (plan-frontend F6, tareas 1 a 6) con el adaptador real, MSW y el
// repositorio inyectado por Context: invalidación tras aceptar, rechazar, invitar, cancelar, cambiar
// el rol, quitar y abandonar, y la de los errores «desfasados».
import { act, renderHook, waitFor } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppError } from '@/shared/domain';

import type { Project } from '../domain';

import { createProjectsHarness } from '../infrastructure/__mocks__/projectsHarness';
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
} from '../infrastructure/__mocks__/projectsServer';

import {
  useAcceptInvitation,
  useCancelInvitation,
  useChangeMemberRole,
  useDeclineInvitation,
  useInviteMember,
  useLeaveProject,
  useRemoveMember,
} from './membershipMutations';
import { invitationKeys, projectKeys } from './projectKeys';
import {
  INVITATIONS_PAGE_SIZE,
  PROJECTS_PAGE_SIZE,
  useMyInvitations,
  usePendingInvitationsCount,
  useProjectInvitations,
} from './queries';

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

type Harness = ReturnType<typeof setup>;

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

const isInvalidated = (harness: Harness, key: readonly unknown[]) =>
  harness.queryClient.getQueryState(key)?.isInvalidated ?? false;

const MINE = invitationKeys.minePage(1, INVITATIONS_PAGE_SIZE);
const LIST = projectKeys.list(1, PROJECTS_PAGE_SIZE);
const PENDING = projectKeys.invitations(PROJECT_ID, 1, INVITATIONS_PAGE_SIZE);
const DETAIL = projectKeys.detail(PROJECT_ID);
const emptyPage = { data: [], meta: { page: 1, pageSize: 100, total: 0 } };

// Siembra las consultas que cada mutación puede invalidar.
function seed(harness: Harness) {
  harness.queryClient.setQueryData(MINE, emptyPage);
  harness.queryClient.setQueryData(LIST, emptyPage);
  harness.queryClient.setQueryData(PENDING, emptyPage);
  harness.queryClient.setQueryData(DETAIL, makeProject());
}

const twoOwners = () =>
  makeProject({
    members: [
      { user: OWNER, role: 'owner' },
      { user: OTHER_OWNER, role: 'owner' },
      { user: MEMBER, role: 'member' },
    ],
  });

describe('consultas de invitaciones', () => {
  it('useMyInvitations pide pageSize=100 y el indicador comparte la misma consulta', async () => {
    const { backend, result } = setup(() => ({ page: useMyInvitations(1), count: usePendingInvitationsCount() }), {
      actor: INVITEE,
      invitations: [makeInvitation()],
    });
    await waitFor(() => expect(result.current.count).toBe(1));
    expect(result.current.page.data?.data[0]?.projectName).toBe('Web corporativa');
    expect(backend.state.calls.myInvitations).toBe(1);
    const url = new URL(backend.state.requests.find((r) => r.route === 'myInvitations')?.url ?? '');
    expect(url.searchParams.get('pageSize')).toBe('100');
  });

  it('el indicador da 0 sin invitaciones', async () => {
    const { result } = setup(() => usePendingInvitationsCount(), { actor: INVITEE });
    await waitFor(() => expect(result.current).toBe(0));
  });

  it('useProjectInvitations no pide nada si no está activada (member)', async () => {
    const { backend, result } = setup(() => useProjectInvitations(PROJECT_ID, 1, false), { actor: MEMBER });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current.fetchStatus).toBe('idle');
    expect(backend.state.calls.projectInvitations).toBe(0);
  });
});

describe('useAcceptInvitation', () => {
  it('escribe el proyecto e invalida las listas y mis invitaciones', async () => {
    const harness = setup(() => useAcceptInvitation(), { actor: INVITEE, invitations: [makeInvitation()] });
    seed(harness);

    await act(() => harness.result.current.mutateAsync(INVITATION_ID));

    expect(harness.queryClient.getQueryData(DETAIL)).toMatchObject({ id: PROJECT_ID });
    expect(isInvalidated(harness, LIST)).toBe(true);
    expect(isInvalidated(harness, MINE)).toBe(true);
  });

  it.each([
    ['PROJECT_ARCHIVED', { projects: [makeProject({ archived: true })] }],
    ['QUOTA_EXCEEDED', { memberQuotaReached: true }],
  ] as [string, Parameters<typeof createProjectsServer>[0]][])(
    'un 422 %s no invalida nada: la invitación sigue pendiente',
    async (code, initial) => {
      const harness = setup(() => useAcceptInvitation(), {
        actor: INVITEE,
        invitations: [makeInvitation()],
        ...initial,
      });
      seed(harness);

      expect((await failure(harness.result.current.mutateAsync(INVITATION_ID))).code).toBe(code);
      expect(isInvalidated(harness, MINE)).toBe(false);
      expect(harness.backend.state.invitations[0]?.status).toBe('pending');
    },
  );

  it('un 404 INVITATION_NOT_FOUND invalida mis invitaciones', async () => {
    const harness = setup(() => useAcceptInvitation(), { actor: INVITEE });
    seed(harness);

    expect((await failure(harness.result.current.mutateAsync(INVITATION_ID))).code).toBe('INVITATION_NOT_FOUND');
    await waitFor(() => expect(isInvalidated(harness, MINE)).toBe(true));
  });
});

describe('useDeclineInvitation', () => {
  it('invalida mis invitaciones, no los proyectos', async () => {
    const harness = setup(() => useDeclineInvitation(), { actor: INVITEE, invitations: [makeInvitation()] });
    seed(harness);

    await act(() => harness.result.current.mutateAsync(INVITATION_ID));

    expect(isInvalidated(harness, MINE)).toBe(true);
    expect(isInvalidated(harness, LIST)).toBe(false);
  });

  it('un 404 INVITATION_NOT_FOUND invalida mis invitaciones', async () => {
    const harness = setup(() => useDeclineInvitation(), { actor: INVITEE });
    seed(harness);
    expect((await failure(harness.result.current.mutateAsync(INVITATION_ID))).code).toBe('INVITATION_NOT_FOUND');
    await waitFor(() => expect(isInvalidated(harness, MINE)).toBe(true));
  });
});

describe('useInviteMember y useCancelInvitation', () => {
  it('invitar invalida las invitaciones del proyecto', async () => {
    const harness = setup(() => useInviteMember(PROJECT_ID));
    seed(harness);

    await act(() => harness.result.current.mutateAsync({ email: 'nueva@example.com', role: 'member' }));

    expect(isInvalidated(harness, PENDING)).toBe(true);
    expect(isInvalidated(harness, DETAIL)).toBe(false);
  });

  it('un 429 rechaza con rateLimited y no invalida nada', async () => {
    const harness = setup(() => useInviteMember(PROJECT_ID), {
      override: { invite: () => errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '60' } }) },
    });
    seed(harness);

    const error = await failure(harness.result.current.mutateAsync({ email: 'nueva@example.com', role: 'member' }));
    expect(error.kind).toBe('rateLimited');
    expect(isInvalidated(harness, PENDING)).toBe(false);
  });

  it('un 403 tras perder el rol invalida el detalle y las invitaciones del proyecto', async () => {
    const harness = setup(() => useInviteMember(PROJECT_ID), { actor: MEMBER });
    seed(harness);

    expect(
      (await failure(harness.result.current.mutateAsync({ email: 'nueva@example.com', role: 'member' }))).kind,
    ).toBe('forbidden');
    await waitFor(() => expect(isInvalidated(harness, DETAIL)).toBe(true));
    expect(isInvalidated(harness, PENDING)).toBe(true);
  });

  it('cancelar invalida las invitaciones del proyecto; un 404 INVITATION_NOT_FOUND también', async () => {
    const harness = setup(() => useCancelInvitation(PROJECT_ID), { invitations: [makeInvitation()] });
    seed(harness);

    await act(() => harness.result.current.mutateAsync(INVITATION_ID));
    expect(isInvalidated(harness, PENDING)).toBe(true);

    harness.queryClient.setQueryData(PENDING, emptyPage);
    expect((await failure(harness.result.current.mutateAsync(INVITATION_ID))).code).toBe('INVITATION_NOT_FOUND');
    await waitFor(() => expect(isInvalidated(harness, PENDING)).toBe(true));
  });
});

describe('useChangeMemberRole y useRemoveMember', () => {
  it('cambiar el rol escribe el proyecto devuelto', async () => {
    const harness = setup(() => useChangeMemberRole(PROJECT_ID));
    seed(harness);

    await act(() => harness.result.current.mutateAsync({ userId: MEMBER.id, role: 'owner' }));

    const project = harness.queryClient.getQueryData<Project>(DETAIL);
    expect(project?.members.find((member) => member.userId === MEMBER.id)?.role).toBe('owner');
    expect(isInvalidated(harness, LIST)).toBe(true);
  });

  it('un 422 LAST_OWNER no invalida nada', async () => {
    const harness = setup(() => useChangeMemberRole(PROJECT_ID));
    seed(harness);
    expect((await failure(harness.result.current.mutateAsync({ userId: OWNER.id, role: 'member' }))).code).toBe(
      'LAST_OWNER',
    );
    expect(isInvalidated(harness, DETAIL)).toBe(false);
  });

  it('un 404 MEMBER_NOT_FOUND invalida el detalle', async () => {
    const harness = setup(() => useChangeMemberRole(PROJECT_ID));
    seed(harness);
    expect((await failure(harness.result.current.mutateAsync({ userId: INVITEE.id, role: 'owner' }))).code).toBe(
      'MEMBER_NOT_FOUND',
    );
    await waitFor(() => expect(isInvalidated(harness, DETAIL)).toBe(true));
  });

  it('quitar invalida el detalle y las listas; un 422 LAST_OWNER, nada', async () => {
    const harness = setup(() => useRemoveMember(PROJECT_ID));
    seed(harness);

    await act(() => harness.result.current.mutateAsync(MEMBER.id));
    expect(isInvalidated(harness, DETAIL)).toBe(true);
    expect(isInvalidated(harness, LIST)).toBe(true);

    seed(harness);
    expect((await failure(harness.result.current.mutateAsync(OWNER.id))).code).toBe('LAST_OWNER');
    expect(isInvalidated(harness, DETAIL)).toBe(false);
  });
});

describe('useLeaveProject', () => {
  it('llama a onLeft, quita el proyecto de la caché e invalida las listas', async () => {
    const onLeft = vi.fn();
    const harness = setup(() => useLeaveProject(PROJECT_ID, onLeft), { projects: [twoOwners()] });
    seed(harness);

    await act(() => harness.result.current.mutateAsync());

    expect(onLeft).toHaveBeenCalledTimes(1);
    expect(harness.queryClient.getQueryData(DETAIL)).toBeUndefined();
    expect(harness.queryClient.getQueryData(PENDING)).toBeUndefined();
    expect(isInvalidated(harness, LIST)).toBe(true);
  });

  it('un 422 LAST_OWNER no llama a onLeft ni toca la caché', async () => {
    const onLeft = vi.fn();
    const harness = setup(() => useLeaveProject(PROJECT_ID, onLeft));
    seed(harness);

    expect((await failure(harness.result.current.mutateAsync())).code).toBe('LAST_OWNER');
    expect(onLeft).not.toHaveBeenCalled();
    expect(harness.queryClient.getQueryData(DETAIL)).toBeDefined();
    expect(isInvalidated(harness, DETAIL)).toBe(false);
  });
});
