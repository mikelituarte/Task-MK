import { ObjectId, type Db } from 'mongodb';
import type { Response } from 'supertest';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { taskListResponseSchema, taskResponseSchema } from '#src/modules/tasks/infrastructure/http/schemas.js';
import {
  createAuthTestApp,
  csrfToken,
  insertUser,
  login,
  type Agent,
  type AuthTestApp,
  type TestUser,
} from '../support/auth.js';
import { migratedDatabase, startMongo, type TestMongo } from '../support/mongo.js';
import { addMember, insertProject, newProjectKey, PROJECTS } from '../support/projects.js';
import { insertTask, TASKS } from '../support/tasks.js';

type TaskDto = z.infer<typeof taskResponseSchema>;

const TASK_QUOTA = 6;

const errorCode = (response: Response): string => (response.body as { error: { code: string } }).error.code;

/** Cuerpo de error sin `requestId`, para comparar respuestas entre sí. */
const withoutRequestId = (response: Response) => {
  const { error } = response.body as { error: Record<string, unknown> };
  const { requestId, ...rest } = error;
  expect(typeof requestId).toBe('string');
  return rest;
};

/** Contrato (§7): cada respuesta se valida contra su esquema; nunca `_id`, `deletedAt` ni `deletedBy`. */
const task = (response: Response): TaskDto => {
  expect(response.text).not.toMatch(/"_id"|"deletedAt"|"deletedBy"|"__v"/);
  return taskResponseSchema.parse(response.body);
};
const taskList = (response: Response) => {
  expect(response.text).not.toMatch(/"_id"|"deletedAt"|"deletedBy"|"__v"/);
  return taskListResponseSchema.parse(response.body);
};

interface Session {
  agent: Agent;
  csrf: string;
  user: TestUser;
}

const MISSING = 'f'.repeat(24);

describe('API de tareas (BE-F7)', () => {
  let mongo: TestMongo;
  let db: Db;
  let ctx: AuthTestApp;

  beforeAll(async () => {
    mongo = await startMongo({ args: ['--noscripting'] });
    db = await migratedDatabase(mongo);
    ctx = await createAuthTestApp(db, { taskQuota: TASK_QUOTA });
  });

  afterAll(async () => {
    await mongo.stop();
  });

  const session = async (): Promise<Session> => {
    const agent = request.agent(ctx.app);
    const user = await insertUser(db);
    return { agent, csrf: await login(agent, user), user };
  };

  const anonymous = async () => {
    const agent = request.agent(ctx.app);
    return { agent, csrf: await csrfToken(agent) };
  };

  /**
   * Proyecto con `owner`, dos `member` y un tercero que es miembro de **otro** proyecto con su
   * propia tarea (`foreignTaskId`): REQ-Z01, Z02.
   */
  const scenario = async (options: { archived?: boolean } = {}) => {
    const owner = await session();
    const member = await session();
    const other = await session();
    const outsider = await session();
    const key = newProjectKey();
    const projectId = await insertProject(db, { ownerId: owner.user.id, key, archived: options.archived ?? false });
    await addMember(db, projectId, member.user.id);
    await addMember(db, projectId, other.user.id);
    const foreignProjectId = await insertProject(db, { ownerId: outsider.user.id });
    const foreignTaskId = await insertTask(db, { projectId: foreignProjectId, reporterId: outsider.user.id });
    return { owner, member, other, outsider, projectId, key, foreignProjectId, foreignTaskId };
  };

  const create = async (actor: Session, projectId: string, body: object = {}) =>
    task(
      await actor.agent
        .post(TASKS.collection(projectId))
        .set('X-CSRF-Token', actor.csrf)
        .send({ title: 'Preparar el informe', type: 'feature', ...body })
        .expect(201),
    );

  describe('POST /projects/:projectId/tasks', () => {
    it('201: todo, medium, reporterId del actor, code secuencial y vacíos D-17 presentes', async () => {
      const s = await scenario();
      const first = await create(s.member, s.projectId, { title: '  Preparar el informe  ' });
      expect(first).toMatchObject({
        projectId: s.projectId,
        code: `${s.key}-1`,
        title: 'Preparar el informe',
        description: '',
        status: 'todo',
        priority: 'medium',
        type: 'feature',
        assigneeId: null,
        reporterId: s.member.user.id,
        dueDate: null,
        estimate: null,
      });
      const second = await create(s.owner, s.projectId, {
        description: 'Línea 1\nLínea 2',
        priority: 'critical',
        assigneeId: s.other.user.id,
        dueDate: '2027-03-01T00:00:00Z',
        estimate: 0,
      });
      expect(second).toMatchObject({
        code: `${s.key}-2`,
        description: 'Línea 1\nLínea 2',
        priority: 'critical',
        assigneeId: s.other.user.id,
        dueDate: '2027-03-01T00:00:00.000Z',
        estimate: 0,
      });
      // También en Mongo: los vacíos son null explícitos, nunca ausentes.
      const doc = await db.collection('tasks').findOne({ _id: new ObjectId(first.id) });
      expect(doc).toMatchObject({ assigneeId: null, dueDate: null, estimate: null, deletedAt: null, deletedBy: null });
    });

    it('null en assigneeId, dueDate y estimate equivale a omitirlos', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId, { assigneeId: null, dueDate: null, estimate: null });
      expect(created).toMatchObject({ assigneeId: null, dueDate: null, estimate: null });
    });

    it('401 sin sesión; 403 sin CSRF', async () => {
      const s = await scenario();
      const anon = await anonymous();
      const unauthenticated = await anon.agent
        .post(TASKS.collection(s.projectId))
        .set('X-CSRF-Token', anon.csrf)
        .send({ title: 'Sin sesión', type: 'bug' });
      expect(unauthenticated.status).toBe(401);
      const noCsrf = await s.member.agent.post(TASKS.collection(s.projectId)).send({ title: 'Sin CSRF', type: 'bug' });
      expect(noCsrf.status).toBe(403);
      expect(errorCode(noCsrf)).toBe('CSRF_INVALID');
    });

    it('404 PROJECT_NOT_FOUND: no miembro (que sí lo es de otro proyecto) igual que un ID inexistente', async () => {
      const s = await scenario();
      const body = { title: 'Ajena', type: 'bug' };
      const outsider = await s.outsider.agent
        .post(TASKS.collection(s.projectId))
        .set('X-CSRF-Token', s.outsider.csrf)
        .send(body);
      const missing = await s.outsider.agent
        .post(TASKS.collection(MISSING))
        .set('X-CSRF-Token', s.outsider.csrf)
        .send(body);
      expect(outsider.status).toBe(404);
      expect(errorCode(outsider)).toBe('PROJECT_NOT_FOUND');
      expect(withoutRequestId(outsider)).toEqual(withoutRequestId(missing));
    });

    it.each([
      ['sin title', { type: 'bug' }],
      ['sin type', { title: 'Válido' }],
      ['title de solo espacios', { title: '     ', type: 'bug' }],
      ['title de 2 tras recortar', { title: ' ab ', type: 'bug' }],
      ['title de 201', { title: 'x'.repeat(201), type: 'bug' }],
      ['description de 10 001', { title: 'Válido', type: 'bug', description: 'x'.repeat(10_001) }],
      ['type fuera de la lista', { title: 'Válido', type: 'epic' }],
      ['priority fuera de la lista', { title: 'Válido', type: 'bug', priority: 'urgent' }],
      ['status al crear', { title: 'Válido', type: 'bug', status: 'done' }],
      ['projectId en el body', { title: 'Válido', type: 'bug', projectId: MISSING }],
      ['reporterId en el body', { title: 'Válido', type: 'bug', reporterId: MISSING }],
      ['code en el body', { title: 'Válido', type: 'bug', code: 'X-1' }],
      ['clave con $', { title: 'Válido', type: 'bug', $set: { status: 'done' } }],
      ['clave con punto', { title: 'Válido', type: 'bug', 'a.b': 1 }],
      ['assigneeId mal formado', { title: 'Válido', type: 'bug', assigneeId: 'abc' }],
      ['assigneeId como objeto', { title: 'Válido', type: 'bug', assigneeId: { $ne: null } }],
      ['dueDate con desplazamiento', { title: 'Válido', type: 'bug', dueDate: '2027-03-01T00:00:00+02:00' }],
      ['dueDate sin hora', { title: 'Válido', type: 'bug', dueDate: '2027-03-01' }],
      ['dueDate inexistente', { title: 'Válido', type: 'bug', dueDate: '2027-02-30T00:00:00Z' }],
      ['dueDate antes de 2000', { title: 'Válido', type: 'bug', dueDate: '1999-12-31T23:59:59Z' }],
      ['dueDate desde 2100', { title: 'Válido', type: 'bug', dueDate: '2100-01-01T00:00:00Z' }],
      ['estimate decimal', { title: 'Válido', type: 'bug', estimate: 1.5 }],
      ['estimate negativo', { title: 'Válido', type: 'bug', estimate: -1 }],
      ['estimate como string', { title: 'Válido', type: 'bug', estimate: '3' }],
      ['estimate enorme', { title: 'Válido', type: 'bug', estimate: 1e308 }],
      ['estimate por encima del máximo', { title: 'Válido', type: 'bug', estimate: 1_000_001 }],
    ])('400 VALIDATION_ERROR: %s', async (_label, body) => {
      const s = await scenario();
      const response = await s.member.agent
        .post(TASKS.collection(s.projectId))
        .set('X-CSRF-Token', s.member.csrf)
        .send(body);
      expect(response.status).toBe(400);
      expect(errorCode(response)).toBe('VALIDATION_ERROR');
    });

    it('acepta fechas pasadas y cualquier instante UTC con Z (D-47)', async () => {
      const s = await scenario();
      const past = await create(s.member, s.projectId, { dueDate: '2001-05-04T13:45:00.5Z' });
      expect(past.dueDate).toBe('2001-05-04T13:45:00.500Z');
    });

    it('422 ASSIGNEE_NOT_MEMBER con un no miembro, sin consumir code', async () => {
      const s = await scenario();
      const response = await s.member.agent
        .post(TASKS.collection(s.projectId))
        .set('X-CSRF-Token', s.member.csrf)
        .send({ title: 'Asignada fuera', type: 'bug', assigneeId: s.outsider.user.id });
      expect(response.status).toBe(422);
      expect(errorCode(response)).toBe('ASSIGNEE_NOT_MEMBER');
      expect((await create(s.member, s.projectId)).code).toBe(`${s.key}-1`);
    });

    it('REQ-Z09: superar la cuota (inyectada) da 422 QUOTA_EXCEEDED, contando las eliminadas (D-25)', async () => {
      const s = await scenario();
      const created = [];
      for (let i = 0; i < TASK_QUOTA; i += 1) {
        created.push(await create(s.member, s.projectId));
      }
      await s.member.agent.delete(TASKS.task(created[0]!.id)).set('X-CSRF-Token', s.member.csrf).expect(204);
      const response = await s.member.agent
        .post(TASKS.collection(s.projectId))
        .set('X-CSRF-Token', s.member.csrf)
        .send({ title: 'Una de más', type: 'bug' });
      expect(response.status).toBe(422);
      expect(errorCode(response)).toBe('QUOTA_EXCEEDED');
    });
  });

  describe('GET /projects/:projectId/tasks', () => {
    it('200 paginado del proyecto: sin eliminadas ni tareas de otros proyectos; -createdAt por defecto', async () => {
      const s = await scenario();
      const a = await create(s.member, s.projectId, { title: 'Primera tarea' });
      ctx.clock.advance(1);
      const b = await create(s.member, s.projectId, { title: 'Segunda tarea' });
      ctx.clock.advance(1);
      const c = await create(s.member, s.projectId, { title: 'Tercera tarea' });
      await s.member.agent.delete(TASKS.task(b.id)).set('X-CSRF-Token', s.member.csrf).expect(204);
      const list = taskList(await s.owner.agent.get(TASKS.collection(s.projectId)).expect(200));
      expect(list.data.map((t) => t.id)).toEqual([c.id, a.id]);
      expect(list.meta).toEqual({ page: 1, pageSize: 20, total: 2 });
      const second = taskList(
        await s.owner.agent.get(TASKS.collection(s.projectId)).query({ page: '2', pageSize: '1' }).expect(200),
      );
      expect(second.data.map((t) => t.id)).toEqual([a.id]);
      expect(second.meta).toEqual({ page: 2, pageSize: 1, total: 2 });
    });

    it('filtra por status, priority, type y assigneeId, y ordena por priority (low < … < critical)', async () => {
      const s = await scenario();
      const low = await create(s.member, s.projectId, { priority: 'low', type: 'bug' });
      const critical = await create(s.member, s.projectId, { priority: 'critical', assigneeId: s.other.user.id });
      const high = await create(s.member, s.projectId, { priority: 'high' });
      await s.member.agent
        .patch(TASKS.status(high.id))
        .set('X-CSRF-Token', s.member.csrf)
        .send({ status: 'blocked' })
        .expect(200);
      const get = async (query: Record<string, string>) =>
        taskList(await s.member.agent.get(TASKS.collection(s.projectId)).query(query).expect(200)).data.map(
          (t) => t.id,
        );
      expect(await get({ status: 'blocked' })).toEqual([high.id]);
      expect(await get({ priority: 'low' })).toEqual([low.id]);
      expect(await get({ type: 'bug' })).toEqual([low.id]);
      expect(await get({ assigneeId: s.other.user.id })).toEqual([critical.id]);
      expect(await get({ sort: 'priority' })).toEqual([low.id, high.id, critical.id]);
      expect(await get({ sort: '-priority' })).toEqual([critical.id, high.id, low.id]);
      // todo (low y critical, por _id) antes que blocked (D-24).
      expect(await get({ sort: 'status' })).toEqual([low.id, critical.id, high.id]);
    });

    it('q busca en title y description con stemming en español; no devuelve eliminadas ni de otros proyectos', async () => {
      const s = await scenario();
      const byTitle = await create(s.member, s.projectId, { title: 'Preparar el despliegue' });
      const byDescription = await create(s.member, s.projectId, {
        title: 'Otra cosa',
        description: 'Coordinar despliegues',
      });
      const removed = await create(s.member, s.projectId, { title: 'Despliegue descartado' });
      await s.member.agent.delete(TASKS.task(removed.id)).set('X-CSRF-Token', s.member.csrf).expect(204);
      await insertTask(db, {
        projectId: s.foreignProjectId,
        reporterId: s.outsider.user.id,
        title: 'Despliegue ajeno',
      });
      const found = taskList(
        await s.member.agent.get(TASKS.collection(s.projectId)).query({ q: 'despliegues' }).expect(200),
      );
      expect(found.data.map((t) => t.id).sort()).toEqual([byTitle.id, byDescription.id].sort());
      expect(found.meta.total).toBe(2);
    });

    it('permitido en un proyecto archivado (REQ-Z06)', async () => {
      const s = await scenario({ archived: true });
      await insertTask(db, { projectId: s.projectId, reporterId: s.member.user.id });
      expect(taskList(await s.member.agent.get(TASKS.collection(s.projectId)).expect(200)).meta.total).toBe(1);
    });

    it('401 sin sesión; 404 a un miembro de otro proyecto, igual que un ID inexistente', async () => {
      const s = await scenario();
      expect((await request(ctx.app).get(TASKS.collection(s.projectId))).status).toBe(401);
      const outsider = await s.outsider.agent.get(TASKS.collection(s.projectId));
      const missing = await s.outsider.agent.get(TASKS.collection(MISSING));
      expect(outsider.status).toBe(404);
      expect(errorCode(outsider)).toBe('PROJECT_NOT_FOUND');
      expect(withoutRequestId(outsider)).toEqual(withoutRequestId(missing));
    });

    it.each([
      ['status[$ne]', 'status[$ne]=todo'],
      ['status repetido', 'status=todo&status=done'],
      ['status fuera de la lista', 'status=archived'],
      ['priority repetido', 'priority=low&priority=high'],
      ['type[$in]', 'type[$in]=bug'],
      ['assigneeId mal formado', 'assigneeId=xyz'],
      ['assigneeId[$ne]', 'assigneeId[$ne]=x'],
      ['sort fuera de la lista', 'sort=title'],
      ['sort con dos guiones', 'sort=--createdAt'],
      ['sort repetido', 'sort=status&sort=priority'],
      ['q de 101', `q=${'a'.repeat(101)}`],
      ['q vacío', 'q='],
      ['q de solo espacios', 'q=%20%20'],
      ['q repetido', 'q=a&q=b'],
      ['page=0', 'page=0'],
      ['page=1001', 'page=1001'],
      ['pageSize=101', 'pageSize=101'],
      ['pageSize=0', 'pageSize=0'],
      ['clave desconocida', 'projectId=abc'],
      ['clave con punto', 'a.b=1'],
      ['clave con $', '$where=1'],
    ])('400 VALIDATION_ERROR (REQ-Z08): %s', async (_label, query) => {
      const s = await scenario();
      const response = await s.member.agent.get(`${TASKS.collection(s.projectId)}?${query}`);
      expect(response.status).toBe(400);
      expect(errorCode(response)).toBe('VALIDATION_ERROR');
    });

    it('400 con projectId mal formado; 200 con q de 100 y límites máximos', async () => {
      const s = await scenario();
      expect((await s.member.agent.get(TASKS.collection('xyz'))).status).toBe(400);
      expect((await s.member.agent.get(TASKS.collection(MISSING.toUpperCase()))).status).toBe(400);
      await s.member.agent
        .get(TASKS.collection(s.projectId))
        .query({ q: 'a'.repeat(100), page: '1000', pageSize: '100', sort: '-dueDate' })
        .expect(200);
    });
  });

  describe('GET /tasks/:taskId', () => {
    it('200 para cualquier miembro, también archivado', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId);
      expect(task(await s.other.agent.get(TASKS.task(created.id)).expect(200))).toEqual(created);
      await db.collection('projects').updateOne({ _id: new ObjectId(s.projectId) }, { $set: { archived: true } });
      await s.owner.agent.get(TASKS.task(created.id)).expect(200);
    });

    it('404 TASK_NOT_FOUND idéntico para inexistente, eliminada y tarea de otro proyecto donde sí es miembro', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId);
      await s.member.agent.delete(TASKS.task(created.id)).set('X-CSRF-Token', s.member.csrf).expect(204);
      const deleted = await s.member.agent.get(TASKS.task(created.id));
      const missing = await s.member.agent.get(TASKS.task(MISSING));
      const foreign = await s.member.agent.get(TASKS.task(s.foreignTaskId));
      for (const response of [deleted, missing, foreign]) {
        expect(response.status).toBe(404);
        expect(errorCode(response)).toBe('TASK_NOT_FOUND');
      }
      expect(withoutRequestId(deleted)).toEqual(withoutRequestId(missing));
      expect(withoutRequestId(foreign)).toEqual(withoutRequestId(missing));
    });

    it('401 sin sesión; 400 con taskId mal formado o query', async () => {
      const s = await scenario();
      expect((await request(ctx.app).get(TASKS.task(s.foreignTaskId))).status).toBe(401);
      expect((await s.member.agent.get(TASKS.task('123'))).status).toBe(400);
      expect((await s.member.agent.get(`${TASKS.task(s.foreignTaskId)}?x=1`)).status).toBe(400);
    });
  });

  describe('PATCH /tasks/:taskId', () => {
    it('200: lista cerrada; null y "" vacían; status no cambia', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId, {
        description: 'Algo',
        assigneeId: s.other.user.id,
        dueDate: '2027-01-01T00:00:00Z',
        estimate: 8,
      });
      ctx.clock.advance(60);
      const updated = task(
        await s.other.agent
          .patch(TASKS.task(created.id))
          .set('X-CSRF-Token', s.other.csrf)
          .send({
            title: ' Nuevo título ',
            description: '',
            assigneeId: null,
            dueDate: null,
            estimate: null,
            priority: 'low',
            type: 'spike',
          })
          .expect(200),
      );
      expect(updated).toMatchObject({
        id: created.id,
        code: created.code,
        reporterId: s.member.user.id,
        title: 'Nuevo título',
        description: '',
        assigneeId: null,
        dueDate: null,
        estimate: null,
        priority: 'low',
        type: 'spike',
        status: 'todo',
        createdAt: created.createdAt,
      });
      expect(updated.updatedAt).not.toBe(created.updatedAt);
    });

    it('repetir los valores actuales responde 200 y actualiza updatedAt', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId);
      ctx.clock.advance(60);
      const same = task(
        await s.member.agent
          .patch(TASKS.task(created.id))
          .set('X-CSRF-Token', s.member.csrf)
          .send({ title: created.title })
          .expect(200),
      );
      expect(same.updatedAt).toBe(ctx.clock.now().toISOString());
    });

    it.each([
      ['{}', {}],
      ['status (REQ-Z03)', { status: 'done' }],
      ['projectId (REQ-Z03)', { projectId: MISSING }],
      ['reporterId (REQ-Z03)', { reporterId: MISSING }],
      ['code (REQ-Z03)', { code: 'X-9' }],
      ['deletedAt (REQ-Z03)', { deletedAt: null }],
      ['deletedBy', { deletedBy: null }],
      ['id', { id: MISSING }],
      ['createdAt', { createdAt: '2026-01-01T00:00:00Z' }],
      ['updatedAt', { updatedAt: '2026-01-01T00:00:00Z' }],
      ['title null', { title: null }],
      ['description null', { description: null }],
      ['priority null', { priority: null }],
      ['title de solo espacios', { title: '   ' }],
      ['clave con $', { $set: { title: 'x' } }],
      ['estimate decimal', { estimate: 2.5 }],
      ['dueDate con desplazamiento', { dueDate: '2027-01-01T00:00:00-05:00' }],
    ])('400 VALIDATION_ERROR: %s', async (_label, body) => {
      const s = await scenario();
      const created = await create(s.member, s.projectId);
      const response = await s.member.agent.patch(TASKS.task(created.id)).set('X-CSRF-Token', s.member.csrf).send(body);
      expect(response.status).toBe(400);
      expect(errorCode(response)).toBe('VALIDATION_ERROR');
    });

    it('ASSIGNEE_NOT_MEMBER al cambiar a un no miembro; 200 si no se toca un exmiembro asignado (D-34)', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId, { assigneeId: s.other.user.id });
      const notMember = await s.member.agent
        .patch(TASKS.task(created.id))
        .set('X-CSRF-Token', s.member.csrf)
        .send({ assigneeId: s.outsider.user.id });
      expect(notMember.status).toBe(422);
      expect(errorCode(notMember)).toBe('ASSIGNEE_NOT_MEMBER');
      // El owner retira al asignado por la API real: la tarea conserva su assigneeId.
      await s.owner.agent
        .delete(PROJECTS.member(s.projectId, s.other.user.id))
        .set('X-CSRF-Token', s.owner.csrf)
        .expect(204);
      const untouched = task(
        await s.member.agent
          .patch(TASKS.task(created.id))
          .set('X-CSRF-Token', s.member.csrf)
          .send({ title: 'Sigue asignada' })
          .expect(200),
      );
      expect(untouched.assigneeId).toBe(s.other.user.id);
      await s.member.agent
        .patch(TASKS.task(created.id))
        .set('X-CSRF-Token', s.member.csrf)
        .send({ assigneeId: s.other.user.id, estimate: 1 })
        .expect(200);
    });

    it('401, 403 sin CSRF, 404 (no miembro, eliminada) y 422 en archivado', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId);
      const anon = await anonymous();
      expect(
        (await anon.agent.patch(TASKS.task(created.id)).set('X-CSRF-Token', anon.csrf).send({ title: 'Anon' })).status,
      ).toBe(401);
      expect((await s.member.agent.patch(TASKS.task(created.id)).send({ title: 'Sin CSRF' })).status).toBe(403);
      const foreign = await s.outsider.agent
        .patch(TASKS.task(created.id))
        .set('X-CSRF-Token', s.outsider.csrf)
        .send({ title: 'Ajena' });
      expect(foreign.status).toBe(404);
      expect(errorCode(foreign)).toBe('TASK_NOT_FOUND');
      await db.collection('projects').updateOne({ _id: new ObjectId(s.projectId) }, { $set: { archived: true } });
      const archived = await s.member.agent
        .patch(TASKS.task(created.id))
        .set('X-CSRF-Token', s.member.csrf)
        .send({ title: 'Archivada' });
      expect(archived.status).toBe(422);
      expect(errorCode(archived)).toBe('PROJECT_ARCHIVED');
    });
  });

  describe('PATCH /tasks/:taskId/status', () => {
    it('200: transiciones libres; el mismo estado no cambia updatedAt', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId);
      ctx.clock.advance(60);
      const same = task(
        await s.member.agent
          .patch(TASKS.status(created.id))
          .set('X-CSRF-Token', s.member.csrf)
          .send({ status: 'todo' })
          .expect(200),
      );
      expect(same.updatedAt).toBe(created.updatedAt);
      for (const status of ['done', 'todo', 'blocked', 'in_review', 'in_progress']) {
        const changed = task(
          await s.other.agent
            .patch(TASKS.status(created.id))
            .set('X-CSRF-Token', s.other.csrf)
            .send({ status })
            .expect(200),
        );
        expect(changed.status).toBe(status);
      }
    });

    it.each([
      ['sin status', {}],
      ['status fuera de la lista', { status: 'archived' }],
      ['clave extra', { status: 'done', title: 'x' }],
      ['status como objeto', { status: { $ne: 'todo' } }],
    ])('400 VALIDATION_ERROR: %s', async (_label, body) => {
      const s = await scenario();
      const created = await create(s.member, s.projectId);
      const response = await s.member.agent
        .patch(TASKS.status(created.id))
        .set('X-CSRF-Token', s.member.csrf)
        .send(body);
      expect(response.status).toBe(400);
    });

    it('401, 403 sin CSRF, 404 a un miembro de otro proyecto y 422 en archivado', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId);
      expect((await request(ctx.app).patch(TASKS.status(created.id)).send({ status: 'done' })).status).toBe(401);
      expect((await s.member.agent.patch(TASKS.status(created.id)).send({ status: 'done' })).status).toBe(403);
      const foreign = await s.outsider.agent
        .patch(TASKS.status(created.id))
        .set('X-CSRF-Token', s.outsider.csrf)
        .send({ status: 'done' });
      expect(errorCode(foreign)).toBe('TASK_NOT_FOUND');
      await db.collection('projects').updateOne({ _id: new ObjectId(s.projectId) }, { $set: { archived: true } });
      const archived = await s.member.agent
        .patch(TASKS.status(created.id))
        .set('X-CSRF-Token', s.member.csrf)
        .send({ status: 'done' });
      expect(archived.status).toBe(422);
      expect(errorCode(archived)).toBe('PROJECT_ARCHIVED');
    });
  });

  describe('DELETE /tasks/:taskId', () => {
    it('204 para el autor y el owner; tras borrar: 404, fuera de listados y de q, y el code no se reutiliza', async () => {
      const s = await scenario();
      const mine = await create(s.member, s.projectId, { title: 'Informe trimestral' });
      const another = await create(s.other, s.projectId);
      await s.member.agent.delete(TASKS.task(mine.id)).set('X-CSRF-Token', s.member.csrf).expect(204);
      await s.owner.agent.delete(TASKS.task(another.id)).set('X-CSRF-Token', s.owner.csrf).expect(204);
      expect((await s.member.agent.get(TASKS.task(mine.id))).status).toBe(404);
      expect(taskList(await s.member.agent.get(TASKS.collection(s.projectId)).expect(200)).meta.total).toBe(0);
      expect(
        taskList(await s.member.agent.get(TASKS.collection(s.projectId)).query({ q: 'informe' }).expect(200)).data,
      ).toEqual([]);
      expect((await create(s.member, s.projectId)).code).toBe(`${s.key}-3`);
      const doc = await db.collection('tasks').findOne({ _id: new ObjectId(mine.id) });
      expect(doc).toMatchObject({ deletedBy: new ObjectId(s.member.user.id) });
      expect(doc?.['deletedAt']).toBeInstanceOf(Date);
    });

    it('evento task.deleted con projectId y taskId; ni title, ni description, ni code en eventos ni logs', async () => {
      const s = await scenario();
      const marker = `marcador-${new ObjectId().toHexString()}`;
      const created = await create(s.member, s.projectId, {
        title: `Título ${marker}`,
        description: `Texto ${marker}`,
      });
      await s.member.agent.delete(TASKS.task(created.id)).set('X-CSRF-Token', s.member.csrf).expect(204);
      const event = ctx.events.events.findLast((candidate) => candidate.event === 'task.deleted');
      expect(event).toMatchObject({
        event: 'task.deleted',
        userId: s.member.user.id,
        result: 'success',
        details: { projectId: s.projectId, taskId: created.id },
      });
      expect(typeof event?.ip).toBe('string');
      expect(typeof event?.requestId).toBe('string');
      expect(JSON.stringify(ctx.events.events)).not.toContain(marker);
      expect(JSON.stringify(ctx.events.events)).not.toContain(created.code);
      expect(ctx.logs.text).not.toContain(marker);
    });

    it('403 FORBIDDEN a un member no autor (antes que el archivado) con abuse.forbidden', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId);
      const forbidden = await s.other.agent.delete(TASKS.task(created.id)).set('X-CSRF-Token', s.other.csrf);
      expect(forbidden.status).toBe(403);
      expect(errorCode(forbidden)).toBe('FORBIDDEN');
      expect(ctx.events.events.at(-1)).toMatchObject({ event: 'abuse.forbidden', userId: s.other.user.id });
      await db.collection('projects').updateOne({ _id: new ObjectId(s.projectId) }, { $set: { archived: true } });
      expect((await s.other.agent.delete(TASKS.task(created.id)).set('X-CSRF-Token', s.other.csrf)).status).toBe(403);
      const archived = await s.member.agent.delete(TASKS.task(created.id)).set('X-CSRF-Token', s.member.csrf);
      expect(archived.status).toBe(422);
      expect(errorCode(archived)).toBe('PROJECT_ARCHIVED');
    });

    it('401, 403 sin CSRF, 404 (otro proyecto, ya eliminada) y 400 con ID mal formado', async () => {
      const s = await scenario();
      const created = await create(s.member, s.projectId);
      expect((await request(ctx.app).delete(TASKS.task(created.id))).status).toBe(401);
      expect((await s.member.agent.delete(TASKS.task(created.id))).status).toBe(403);
      expect(
        errorCode(await s.member.agent.delete(TASKS.task(s.foreignTaskId)).set('X-CSRF-Token', s.member.csrf)),
      ).toBe('TASK_NOT_FOUND');
      await s.member.agent.delete(TASKS.task(created.id)).set('X-CSRF-Token', s.member.csrf).expect(204);
      const again = await s.member.agent.delete(TASKS.task(created.id)).set('X-CSRF-Token', s.member.csrf);
      expect(again.status).toBe(404);
      expect(errorCode(again)).toBe('TASK_NOT_FOUND');
      expect((await s.member.agent.delete(TASKS.task('zz')).set('X-CSRF-Token', s.member.csrf)).status).toBe(400);
    });
  });
});
