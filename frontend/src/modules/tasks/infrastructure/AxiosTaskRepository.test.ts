// Adaptador HTTP de tasks (plan-frontend F7, tarea 2; §6.2): cada operación con MSW, sus errores, los
// payloads cerrados (REQ-Z03), la query solo con claves válidas (REQ-Z08) y respuestas que incumplen
// el contrato.
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { AppError } from '@/shared/domain';
import { createHttpClient, useSessionStore } from '@/shared/infrastructure/http';

import { DEFAULT_TASK_FILTERS, type CreateTaskInput, type TaskChanges } from '../domain';

import { createAxiosTaskRepository } from './AxiosTaskRepository';
import {
  API,
  AUTHOR,
  createTasksServer,
  FORMER_ID,
  makeProject,
  makeTask,
  MEMBER,
  OTHER_PROJECT_ID,
  OWNER,
  PROJECT_ID,
  requestsOf,
  searchOf,
  TASK_ID,
  UNKNOWN_ID,
} from './__mocks__/tasksServer';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup(initial: Parameters<typeof createTasksServer>[0] = {}) {
  useSessionStore.setState({ hasSession: true });
  const backend = createTasksServer(initial);
  server.use(...backend.handlers);
  const client = createHttpClient({ locks: null });
  return { backend, repository: createAxiosTaskRepository(client) };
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
const FORBIDDEN_KEYS = ['status', 'projectId', 'reporterId', 'code', 'id', 'createdAt', 'updatedAt'];

describe('AxiosTaskRepository', () => {
  describe('list', () => {
    it('envía solo page, pageSize y sort sin filtros, y normaliza los vacíos', async () => {
      const { backend, repository } = setup({
        tasks: [makeTask({ description: '', assigneeId: null, dueDate: null, estimate: null })],
      });
      const page = await repository.list(PROJECT_ID, DEFAULT_TASK_FILTERS);
      expect(page.meta).toEqual({ page: 1, pageSize: 20, total: 1 });
      const task = page.data[0];
      expect(task).toBeDefined();
      expect(task && 'description' in task).toBe(false);
      expect(task && 'assigneeId' in task).toBe(false);
      expect(task && 'dueDate' in task).toBe(false);
      expect(task && 'estimate' in task).toBe(false);
      const search = searchOf(requestsOf(backend, 'list')[0]);
      expect([...search.keys()].sort()).toEqual(['page', 'pageSize', 'sort']);
    });

    it('envía cada filtro con un único valor', async () => {
      const { backend, repository } = setup();
      await repository.list(PROJECT_ID, {
        status: 'todo',
        priority: 'medium',
        type: 'feature',
        assigneeId: MEMBER.id,
        q: 'formulario',
        sort: 'dueDate',
        page: 1,
        pageSize: 50,
      });
      const search = searchOf(requestsOf(backend, 'list')[0]);
      expect(Object.fromEntries(search)).toEqual({
        status: 'todo',
        priority: 'medium',
        type: 'feature',
        assigneeId: MEMBER.id,
        q: 'formulario',
        sort: 'dueDate',
        page: '1',
        pageSize: '50',
      });
      for (const key of search.keys()) {
        expect(search.getAll(key)).toHaveLength(1);
      }
    });

    it('no envía q vacío ni de solo espacios', async () => {
      const { backend, repository } = setup();
      await repository.list(PROJECT_ID, { ...DEFAULT_TASK_FILTERS, q: '   ' });
      expect(searchOf(requestsOf(backend, 'list')[0]).has('q')).toBe(false);
    });

    it('un proyecto ajeno da 404 PROJECT_NOT_FOUND; un ID mal formado, el mismo 404 sin petición', async () => {
      const { backend, repository } = setup();
      const error = await rejection(repository.list(UNKNOWN_ID, DEFAULT_TASK_FILTERS));
      expect([error.kind, error.code]).toEqual(['notFound', 'PROJECT_NOT_FOUND']);
      const malformed = await rejection(repository.list('../projects', DEFAULT_TASK_FILTERS));
      expect([malformed.kind, malformed.code]).toEqual(['notFound', 'PROJECT_NOT_FOUND']);
      expect(backend.state.calls.list).toBe(1);
    });

    it('da contract si la respuesta no cumple el DTO', async () => {
      const { repository } = setup();
      server.use(
        http.get(`${API}/projects/:projectId/tasks`, () =>
          HttpResponse.json({
            data: [{ ...makeTask(), status: 'archived' }],
            meta: { page: 1, pageSize: 20, total: 1 },
          }),
        ),
      );
      expect((await rejection(repository.list(PROJECT_ID, DEFAULT_TASK_FILTERS))).kind).toBe('contract');
    });

    it('tolera campos añadidos y no los pasa al dominio (D-08)', async () => {
      const { repository } = setup();
      server.use(
        http.get(`${API}/projects/:projectId/tasks`, () =>
          HttpResponse.json({ data: [{ ...makeTask(), extra: 'x' }], meta: { page: 1, pageSize: 20, total: 1 } }),
        ),
      );
      const page = await repository.list(PROJECT_ID, DEFAULT_TASK_FILTERS);
      expect(page.data[0] && 'extra' in page.data[0]).toBe(false);
    });
  });

  describe('get', () => {
    it('devuelve la tarea con sus valores', async () => {
      const { repository } = setup();
      const task = await repository.get(TASK_ID);
      expect(task).toMatchObject({
        id: TASK_ID,
        code: 'WEB-1',
        description: 'Primera línea.\nSegunda línea.',
        assigneeId: MEMBER.id,
        dueDate: '2027-03-01T00:00:00.000Z',
        estimate: 3,
      });
    });

    it('inexistente, de otro proyecto y mal formado dan el mismo 404 TASK_NOT_FOUND', async () => {
      const { backend, repository } = setup({
        projects: [makeProject(), makeProject({ id: OTHER_PROJECT_ID, members: [{ user: AUTHOR, role: 'owner' }] })],
        tasks: [makeTask({ projectId: OTHER_PROJECT_ID })],
      });
      for (const id of [UNKNOWN_ID, TASK_ID, 'not-an-id']) {
        const error = await rejection(repository.get(id));
        expect([error.kind, error.code]).toEqual(['notFound', 'TASK_NOT_FOUND']);
      }
      expect(backend.state.calls.get).toBe(2);
    });

    it('da contract con dueDate sin zona o estimate decimal', async () => {
      const { repository } = setup();
      for (const broken of [{ dueDate: '2027-03-01' }, { estimate: 1.5 }]) {
        server.use(http.get(`${API}/tasks/:taskId`, () => HttpResponse.json({ ...makeTask(), ...broken })));
        expect((await rejection(repository.get(TASK_ID))).kind).toBe('contract');
      }
    });
  });

  describe('create', () => {
    it('envía solo los campos del alta, sin vacíos, y nunca status, projectId, reporterId ni code', async () => {
      const { backend, repository } = setup();
      // Una entrada con claves de más (p. ej. reenviada desde otro objeto) no las propaga.
      const input = {
        title: 'Nueva tarea',
        type: 'bug',
        description: '',
        priority: 'high',
        status: 'done',
        projectId: PROJECT_ID,
        reporterId: MEMBER.id,
        code: 'WEB-9',
      } as unknown as CreateTaskInput;
      const task = await repository.create(PROJECT_ID, input);
      expect(lastBody(backend)).toEqual({ title: 'Nueva tarea', type: 'bug', priority: 'high' });
      expect(task.status).toBe('todo');
      expect(task.reporterId).toBe(OWNER.id);
    });

    it('envía asignado, fecha y estimación cuando existen', async () => {
      const { backend, repository } = setup();
      await repository.create(PROJECT_ID, {
        title: 'Con todo',
        type: 'feature',
        description: 'Texto',
        assigneeId: MEMBER.id,
        dueDate: '2027-03-01T00:00:00.000Z',
        estimate: 0,
      });
      expect(lastBody(backend)).toEqual({
        title: 'Con todo',
        type: 'feature',
        description: 'Texto',
        assigneeId: MEMBER.id,
        dueDate: '2027-03-01T00:00:00.000Z',
        estimate: 0,
      });
    });

    it.each([
      ['400 con details', { title: 'ab', type: 'feature' }, {}, ['validation', 'VALIDATION_ERROR']],
      [
        '422 ASSIGNEE_NOT_MEMBER',
        { title: 'Tarea', type: 'feature', assigneeId: FORMER_ID },
        {},
        ['business', 'ASSIGNEE_NOT_MEMBER'],
      ],
      [
        '422 QUOTA_EXCEEDED',
        { title: 'Tarea', type: 'feature' },
        { quotaReached: true },
        ['business', 'QUOTA_EXCEEDED'],
      ],
      [
        '422 PROJECT_ARCHIVED',
        { title: 'Tarea', type: 'feature' },
        { projects: [makeProject({ archived: true })] },
        ['business', 'PROJECT_ARCHIVED'],
      ],
    ] as const)('propaga %s', async (_name, input, initial, [kind, code]) => {
      const { repository } = setup(initial as Parameters<typeof setup>[0]);
      const error = await rejection(repository.create(PROJECT_ID, input));
      expect([error.kind, error.code]).toEqual([kind, code]);
      if (code === 'VALIDATION_ERROR') {
        expect(error.details[0]?.field).toBe('title');
      }
    });
  });

  describe('update', () => {
    it('envía solo los cambios; null vacía y nunca lleva claves fuera de la lista', async () => {
      const { backend, repository } = setup();
      const changes = { title: 'Nuevo título', dueDate: null, status: 'done', code: 'X-1' } as unknown as TaskChanges;
      const task = await repository.update(TASK_ID, changes);
      expect(lastBody(backend)).toEqual({ title: 'Nuevo título', dueDate: null });
      expect(task.dueDate).toBeUndefined();
      for (const key of FORBIDDEN_KEYS) {
        expect(lastBody(backend)).not.toHaveProperty(key);
      }
    });

    it('sin cambios no hay petición', async () => {
      const { backend, repository } = setup();
      await rejection(repository.update(TASK_ID, {}));
      expect(backend.state.calls.update).toBe(0);
    });

    it('edita una tarea de un antiguo miembro sin enviar assigneeId (D-34)', async () => {
      const { backend, repository } = setup({ tasks: [makeTask({ assigneeId: FORMER_ID })] });
      const task = await repository.update(TASK_ID, { priority: 'low' });
      expect(lastBody(backend)).toEqual({ priority: 'low' });
      expect(task.assigneeId).toBe(FORMER_ID);
    });

    it('cambiar a un no miembro da 422 ASSIGNEE_NOT_MEMBER', async () => {
      const { repository } = setup();
      const error = await rejection(repository.update(TASK_ID, { assigneeId: FORMER_ID }));
      expect(error.code).toBe('ASSIGNEE_NOT_MEMBER');
    });
  });

  describe('changeStatus', () => {
    it('usa su propia ruta con solo status', async () => {
      const { backend, repository } = setup();
      const task = await repository.changeStatus(TASK_ID, 'in_review');
      const request = requestsOf(backend, 'status')[0];
      expect(request?.method).toBe('PATCH');
      expect(new URL(request?.url ?? '').pathname).toBe(`/api/v1/tasks/${TASK_ID}/status`);
      expect(request?.body).toEqual({ status: 'in_review' });
      expect(task.status).toBe('in_review');
    });

    it('en un proyecto archivado da 422 PROJECT_ARCHIVED', async () => {
      const { repository } = setup({ projects: [makeProject({ archived: true })] });
      expect((await rejection(repository.changeStatus(TASK_ID, 'done'))).code).toBe('PROJECT_ARCHIVED');
    });
  });

  describe('remove', () => {
    it('el owner elimina; un member no autor recibe 403 FORBIDDEN', async () => {
      const owner = setup();
      await owner.repository.remove(TASK_ID);
      expect(owner.backend.state.tasks).toHaveLength(0);

      const member = setup({ actor: MEMBER });
      const error = await rejection(member.repository.remove(TASK_ID));
      expect([error.kind, error.code]).toEqual(['forbidden', 'FORBIDDEN']);
    });

    it('una tarea ya eliminada da 404', async () => {
      const { repository } = setup({ tasks: [] });
      expect((await rejection(repository.remove(TASK_ID))).code).toBe('TASK_NOT_FOUND');
    });
  });
});
