// Adaptador HTTP de projects (plan-frontend F5 y F6, tarea 2; §6.2): cada operación con MSW, sus
// errores, los payloads cerrados (REQ-Z03) y respuestas que incumplen el contrato.
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AppError } from '@/shared/domain';
import { createHttpClient, useSessionStore } from '@/shared/infrastructure/http';

import { createAxiosProjectRepository } from './AxiosProjectRepository';
import {
  API,
  INVITATION_ID,
  INVITEE,
  makeInvitation,
  OTHER_OWNER,
  ARCHIVED_ID,
  createProjectsServer,
  makeProject,
  MEMBER,
  OWNER,
  PROJECT_ID,
  UNKNOWN_ID,
} from './__mocks__/projectsServer';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup(initial: Parameters<typeof createProjectsServer>[0] = {}) {
  useSessionStore.setState({ hasSession: true });
  const backend = createProjectsServer(initial);
  server.use(...backend.handlers);
  const client = createHttpClient({ locks: null });
  return { backend, repository: createAxiosProjectRepository(client) };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => {
      throw new Error('se esperaba un error');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

const lastBody = (backend: ReturnType<typeof setup>['backend']) => backend.state.requests.at(-1)?.body;

describe('AxiosProjectRepository', () => {
  describe('list', () => {
    it('pide page y pageSize y devuelve los proyectos con meta, incluidos los archivados', async () => {
      const { backend, repository } = setup({
        projects: [
          makeProject(),
          makeProject({ id: ARCHIVED_ID, key: 'OLD', archived: true, createdAt: '2026-11-01T10:00:00.000Z' }),
        ],
      });
      const page = await repository.list({ page: 1, pageSize: 20 });
      expect(page.meta).toEqual({ page: 1, pageSize: 20, total: 2 });
      expect(page.data.map((project) => project.key)).toEqual(['WEB', 'OLD']);
      expect(page.data[1]?.archived).toBe(true);
      const url = new URL(backend.state.requests[0]?.url ?? '');
      expect(url.searchParams.get('page')).toBe('1');
      expect(url.searchParams.get('pageSize')).toBe('20');
    });

    it('da contract si la respuesta no cumple el DTO', async () => {
      const { repository } = setup();
      server.use(http.get(`${API}/projects`, () => HttpResponse.json({ data: [{ id: 'x' }], meta: {} })));
      expect((await rejection(repository.list({ page: 1, pageSize: 20 }))).kind).toBe('contract');
    });
  });

  describe('get', () => {
    it('devuelve el proyecto con email de los miembros para un owner', async () => {
      const { repository } = setup();
      const project = await repository.get(PROJECT_ID);
      expect(project.members.map((member) => member.email)).toEqual([OWNER.email, MEMBER.email]);
    });

    it('sin email para un member', async () => {
      const { repository } = setup({ actor: MEMBER });
      const project = await repository.get(PROJECT_ID);
      expect(project.members.every((member) => member.email === undefined)).toBe(true);
    });

    it('un 404 da notFound con PROJECT_NOT_FOUND', async () => {
      const { repository } = setup();
      const error = await rejection(repository.get(UNKNOWN_ID));
      expect(error.kind).toBe('notFound');
      expect(error.code).toBe('PROJECT_NOT_FOUND');
    });

    it.each(['p1', '../auth/me', 'AAAAAAAAAAAAAAAAAAAAAAAA', `${PROJECT_ID}0`])(
      'un ID mal formado (%s) da notFound sin llamar a la API',
      async (id) => {
        const { backend, repository } = setup();
        const error = await rejection(repository.get(id));
        expect(error.kind).toBe('notFound');
        expect(backend.state.calls.get).toBe(0);
      },
    );

    it('da contract si la respuesta no cumple el DTO', async () => {
      const { repository } = setup();
      server.use(http.get(`${API}/projects/:projectId`, () => HttpResponse.json({ id: PROJECT_ID })));
      expect((await rejection(repository.get(PROJECT_ID))).kind).toBe('contract');
    });
  });

  describe('create', () => {
    it('envía solo key, name y description, con CSRF, y devuelve el proyecto', async () => {
      const { backend, repository } = setup({ projects: [] });
      const project = await repository.create({ key: 'APP', name: 'Aplicación', description: 'Texto' });
      expect(project).toMatchObject({ key: 'APP', name: 'Aplicación', description: 'Texto' });
      expect(lastBody(backend)).toEqual({ key: 'APP', name: 'Aplicación', description: 'Texto' });
    });

    it('sin description no envía la clave', async () => {
      const { backend, repository } = setup({ projects: [] });
      const project = await repository.create({ key: 'APP', name: 'Aplicación' });
      expect(lastBody(backend)).toEqual({ key: 'APP', name: 'Aplicación' });
      expect(project).not.toHaveProperty('description');
    });

    it('409 PROJECT_KEY_TAKEN da conflict', async () => {
      const { repository } = setup();
      const error = await rejection(repository.create({ key: 'WEB', name: 'Otra' }));
      expect(error.kind).toBe('conflict');
      expect(error.code).toBe('PROJECT_KEY_TAKEN');
    });

    it('422 QUOTA_EXCEEDED da business', async () => {
      const { repository } = setup({ quotaReached: true });
      const error = await rejection(repository.create({ key: 'APP', name: 'Aplicación' }));
      expect(error.kind).toBe('business');
      expect(error.code).toBe('QUOTA_EXCEEDED');
    });

    it('400 conserva los details para los campos', async () => {
      const { repository } = setup();
      const error = await rejection(repository.create({ key: 'app', name: 'Aplicación' }));
      expect(error.kind).toBe('validation');
      expect(error.details[0]?.field).toBe('key');
    });
  });

  describe('update', () => {
    it('envía solo los campos indicados (REQ-Z03)', async () => {
      const { backend, repository } = setup();
      await repository.update(PROJECT_ID, { name: 'Nuevo nombre' });
      expect(lastBody(backend)).toEqual({ name: 'Nuevo nombre' });
      await repository.update(PROJECT_ID, { description: '' });
      expect(lastBody(backend)).toEqual({ description: '' });
      const project = await repository.update(PROJECT_ID, { name: 'Otro', description: 'Texto' });
      expect(lastBody(backend)).toEqual({ name: 'Otro', description: 'Texto' });
      expect(project).toMatchObject({ name: 'Otro', description: 'Texto' });
    });

    it('no reenvía claves ajenas aunque el objeto las traiga', async () => {
      const { backend, repository } = setup();
      const smuggled = { name: 'Nuevo nombre', key: 'HACK', archived: false, members: [] };
      await repository.update(PROJECT_ID, smuggled);
      expect(lastBody(backend)).toEqual({ name: 'Nuevo nombre' });
    });

    it('403 FORBIDDEN para un member', async () => {
      const { repository } = setup({ actor: MEMBER });
      const error = await rejection(repository.update(PROJECT_ID, { name: 'Nuevo nombre' }));
      expect(error.kind).toBe('forbidden');
      expect(error.code).toBe('FORBIDDEN');
    });

    it('422 PROJECT_ARCHIVED en un archivado', async () => {
      const { repository } = setup({ projects: [makeProject({ archived: true })] });
      const error = await rejection(repository.update(PROJECT_ID, { name: 'Nuevo nombre' }));
      expect(error.code).toBe('PROJECT_ARCHIVED');
    });
  });

  describe('archive y unarchive', () => {
    it('archivan y desarchivan sin cuerpo', async () => {
      const { backend, repository } = setup();
      expect((await repository.archive(PROJECT_ID)).archived).toBe(true);
      expect(lastBody(backend)).toBeUndefined();
      expect((await repository.unarchive(PROJECT_ID)).archived).toBe(false);
      expect(backend.state.requests.at(-1)?.url).toMatch(new RegExp(`/projects/${PROJECT_ID}/unarchive$`, 'u'));
    });

    it('404 si no soy miembro', async () => {
      const { repository } = setup({
        actor: { id: 'eeeeeeeeeeeeeeeeeeeeeeee', name: 'Eva', email: 'eva@example.com' },
      });
      expect((await rejection(repository.archive(PROJECT_ID))).kind).toBe('notFound');
    });

    it('da contract si la respuesta no cumple el DTO', async () => {
      const { repository } = setup();
      server.use(http.post(`${API}/projects/:projectId/archive`, () => HttpResponse.json({ ok: true })));
      expect((await rejection(repository.archive(PROJECT_ID))).kind).toBe('contract');
    });
  });
});

describe('AxiosProjectRepository: invitaciones y miembros (F6)', () => {
  const pathOf = (backend: ReturnType<typeof setup>['backend']) =>
    new URL(backend.state.requests.at(-1)?.url ?? '').pathname;

  describe('invite', () => {
    it('envía solo { email, role } y no devuelve nada (respuesta neutra)', async () => {
      const { backend, repository } = setup();
      const smuggled = { email: 'nueva@example.com', role: 'member' as const, projectId: UNKNOWN_ID, status: 'x' };
      await expect(repository.invite(PROJECT_ID, smuggled)).resolves.toBeUndefined();
      expect(lastBody(backend)).toEqual({ email: 'nueva@example.com', role: 'member' });
      expect(pathOf(backend)).toBe(`/api/v1/projects/${PROJECT_ID}/invitations`);
    });

    it('da contract si el 202 no trae el cuerpo fijo', async () => {
      const { repository } = setup();
      server.use(
        http.post(`${API}/projects/:projectId/invitations`, () =>
          HttpResponse.json({ status: 'created', invitationId: INVITATION_ID }, { status: 202 }),
        ),
      );
      expect((await rejection(repository.invite(PROJECT_ID, { email: 'a@example.com', role: 'member' }))).kind).toBe(
        'contract',
      );
    });

    it('422 QUOTA_EXCEEDED y PROJECT_ARCHIVED dan business con su código', async () => {
      const quota = setup({ memberQuotaReached: true });
      expect(
        (await rejection(quota.repository.invite(PROJECT_ID, { email: 'a@example.com', role: 'member' }))).code,
      ).toBe('QUOTA_EXCEEDED');
      const archived = setup({ projects: [makeProject({ archived: true })] });
      const error = await rejection(archived.repository.invite(PROJECT_ID, { email: 'a@example.com', role: 'member' }));
      expect(error.kind).toBe('business');
      expect(error.code).toBe('PROJECT_ARCHIVED');
    });

    it('un 429 da rateLimited con Retry-After', async () => {
      const { repository } = setup();
      server.use(
        http.post(`${API}/projects/:projectId/invitations`, () =>
          HttpResponse.json(
            { error: { code: 'RATE_LIMITED', message: 'x', details: [], requestId: 'r' } },
            { status: 429, headers: { 'Retry-After': '120' } },
          ),
        ),
      );
      const error = await rejection(repository.invite(PROJECT_ID, { email: 'a@example.com', role: 'member' }));
      expect(error.kind).toBe('rateLimited');
      expect(error.retryAfter).toBe(120);
    });
  });

  describe('listInvitations y cancelInvitation', () => {
    it('lista las pendientes del proyecto con page y pageSize', async () => {
      const { backend, repository } = setup({ invitations: [makeInvitation()] });
      const page = await repository.listInvitations(PROJECT_ID, { page: 1, pageSize: 100 });
      expect(page.meta.total).toBe(1);
      expect(page.data[0]).toEqual({
        id: INVITATION_ID,
        projectId: PROJECT_ID,
        email: INVITEE.email,
        role: 'member',
        invitedBy: OWNER.id,
        expiresAt: '2026-12-29T12:00:00.000Z',
      });
      expect(new URL(backend.state.requests.at(-1)?.url ?? '').searchParams.get('pageSize')).toBe('100');
    });

    it('403 FORBIDDEN para un member', async () => {
      const { repository } = setup({ actor: MEMBER });
      expect((await rejection(repository.listInvitations(PROJECT_ID, { page: 1, pageSize: 100 }))).kind).toBe(
        'forbidden',
      );
    });

    it('da contract si la respuesta no cumple el DTO', async () => {
      const { repository } = setup();
      server.use(
        http.get(`${API}/projects/:projectId/invitations`, () =>
          HttpResponse.json({ data: [{ id: INVITATION_ID, email: 'a@example.com' }], meta: {} }),
        ),
      );
      expect((await rejection(repository.listInvitations(PROJECT_ID, { page: 1, pageSize: 100 }))).kind).toBe(
        'contract',
      );
    });

    it('cancela con DELETE sin cuerpo; una ya no pendiente da INVITATION_NOT_FOUND', async () => {
      const { backend, repository } = setup({ invitations: [makeInvitation()] });
      await expect(repository.cancelInvitation(PROJECT_ID, INVITATION_ID)).resolves.toBeUndefined();
      expect(backend.state.requests.at(-1)).toMatchObject({ method: 'DELETE', body: undefined });
      expect(pathOf(backend)).toBe(`/api/v1/projects/${PROJECT_ID}/invitations/${INVITATION_ID}`);
      const error = await rejection(repository.cancelInvitation(PROJECT_ID, INVITATION_ID));
      expect(error.kind).toBe('notFound');
      expect(error.code).toBe('INVITATION_NOT_FOUND');
    });

    it('un ID de invitación mal formado da INVITATION_NOT_FOUND sin llamar a la API', async () => {
      const { backend, repository } = setup();
      const error = await rejection(repository.cancelInvitation(PROJECT_ID, '../members/me'));
      expect(error.code).toBe('INVITATION_NOT_FOUND');
      expect(backend.state.calls.cancelInvitation).toBe(0);
    });
  });

  describe('mis invitaciones', () => {
    it('lista las mías sin emails, con nombres de proyecto y de quien invita', async () => {
      const { repository } = setup({ actor: INVITEE, invitations: [makeInvitation()] });
      const page = await repository.listMyInvitations({ page: 1, pageSize: 100 });
      expect(page.data).toEqual([
        {
          id: INVITATION_ID,
          projectId: PROJECT_ID,
          projectName: 'Web corporativa',
          role: 'member',
          invitedByName: OWNER.name,
          expiresAt: '2026-12-29T12:00:00.000Z',
        },
      ]);
      expect(page.meta.total).toBe(1);
    });

    it('da contract si la respuesta no cumple el DTO', async () => {
      const { repository } = setup();
      server.use(http.get(`${API}/invitations`, () => HttpResponse.json({ data: [{ id: 'x' }], meta: {} })));
      expect((await rejection(repository.listMyInvitations({ page: 1, pageSize: 100 }))).kind).toBe('contract');
    });

    it('aceptar devuelve el proyecto con el actor como miembro', async () => {
      const { backend, repository } = setup({ actor: INVITEE, invitations: [makeInvitation()] });
      const project = await repository.acceptInvitation(INVITATION_ID);
      expect(project.members.map((member) => member.userId)).toContain(INVITEE.id);
      expect(lastBody(backend)).toBeUndefined();
      expect(pathOf(backend)).toBe(`/api/v1/invitations/${INVITATION_ID}/accept`);
    });

    it('aceptar en un archivado da 422 PROJECT_ARCHIVED', async () => {
      const { repository } = setup({
        actor: INVITEE,
        projects: [makeProject({ archived: true })],
        invitations: [makeInvitation()],
      });
      expect((await rejection(repository.acceptInvitation(INVITATION_ID))).code).toBe('PROJECT_ARCHIVED');
    });

    it('rechazar responde sin cuerpo; repetirlo da INVITATION_NOT_FOUND', async () => {
      const { repository } = setup({ actor: INVITEE, invitations: [makeInvitation()] });
      await expect(repository.declineInvitation(INVITATION_ID)).resolves.toBeUndefined();
      expect((await rejection(repository.declineInvitation(INVITATION_ID))).code).toBe('INVITATION_NOT_FOUND');
    });
  });

  describe('miembros', () => {
    const twoOwners = () =>
      makeProject({
        members: [
          { user: OWNER, role: 'owner' },
          { user: OTHER_OWNER, role: 'owner' },
          { user: MEMBER, role: 'member' },
        ],
      });

    it('cambiar el rol envía solo { role } y devuelve el proyecto', async () => {
      const { backend, repository } = setup();
      const project = await repository.changeMemberRole(PROJECT_ID, MEMBER.id, 'owner');
      expect(lastBody(backend)).toEqual({ role: 'owner' });
      expect(pathOf(backend)).toBe(`/api/v1/projects/${PROJECT_ID}/members/${MEMBER.id}`);
      expect(project.members.find((member) => member.userId === MEMBER.id)?.role).toBe('owner');
    });

    it('degradar al último owner da 422 LAST_OWNER', async () => {
      const { repository } = setup();
      const error = await rejection(repository.changeMemberRole(PROJECT_ID, OWNER.id, 'member'));
      expect(error.kind).toBe('business');
      expect(error.code).toBe('LAST_OWNER');
    });

    it('un miembro que ya no está da MEMBER_NOT_FOUND', async () => {
      const { repository } = setup();
      expect((await rejection(repository.changeMemberRole(PROJECT_ID, INVITEE.id, 'owner'))).code).toBe(
        'MEMBER_NOT_FOUND',
      );
      expect((await rejection(repository.removeMember(PROJECT_ID, INVITEE.id))).code).toBe('MEMBER_NOT_FOUND');
    });

    it('un userId mal formado da MEMBER_NOT_FOUND sin llamar a la API', async () => {
      const { backend, repository } = setup();
      expect((await rejection(repository.removeMember(PROJECT_ID, 'me'))).code).toBe('MEMBER_NOT_FOUND');
      expect(backend.state.calls.removeMember + backend.state.calls.leave).toBe(0);
    });

    it('quitar usa DELETE …/members/:userId; abandonar, …/members/me', async () => {
      const { backend, repository } = setup({ projects: [twoOwners()] });
      await repository.removeMember(PROJECT_ID, MEMBER.id);
      expect(pathOf(backend)).toBe(`/api/v1/projects/${PROJECT_ID}/members/${MEMBER.id}`);
      await repository.leave(PROJECT_ID);
      expect(pathOf(backend)).toBe(`/api/v1/projects/${PROJECT_ID}/members/me`);
      expect(backend.state.requests.at(-1)).toMatchObject({ route: 'leave', method: 'DELETE', body: undefined });
    });

    it('abandonar siendo el último owner da 422 LAST_OWNER', async () => {
      const { repository } = setup();
      expect((await rejection(repository.leave(PROJECT_ID))).code).toBe('LAST_OWNER');
    });
  });
});
