import { ObjectId, type Db } from 'mongodb';
import type { Response } from 'supertest';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { createUserLookup } from '#src/modules/auth/index.js';
import { projectListResponseSchema, projectResponseSchema } from '#src/modules/projects/infrastructure/http/schemas.js';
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

type ProjectDto = z.infer<typeof projectResponseSchema>;

const errorCode = (response: Response): string => (response.body as { error: { code: string } }).error.code;

/** Cuerpo de error sin `requestId`, para comparar respuestas entre sí. */
const withoutRequestId = (response: Response) => {
  const { error } = response.body as { error: Record<string, unknown> };
  const { requestId, ...rest } = error;
  expect(typeof requestId).toBe('string');
  return rest;
};

const project = (response: Response): ProjectDto => projectResponseSchema.parse(response.body);

interface Session {
  agent: Agent;
  csrf: string;
  user: TestUser;
}

describe('API de proyectos (BE-F5)', () => {
  let mongo: TestMongo;
  let db: Db;
  let ctx: AuthTestApp;

  beforeAll(async () => {
    mongo = await startMongo();
    db = await migratedDatabase(mongo);
    ctx = await createAuthTestApp(db, { projectQuota: 3 });
  });

  afterAll(async () => {
    await mongo.stop();
  });

  const session = async (): Promise<Session> => {
    const agent = request.agent(ctx.app);
    const user = await insertUser(db);
    return { agent, csrf: await login(agent, user), user };
  };

  /** Proyecto con un `owner` y un `member` con sesión, y un tercero ajeno. */
  const scenario = async (options: { archived?: boolean; description?: string } = {}) => {
    const owner = await session();
    const member = await session();
    const outsider = await session();
    const projectId = await insertProject(db, {
      ownerId: owner.user.id,
      archived: options.archived ?? false,
      description: options.description ?? 'Descripción inicial',
    });
    await addMember(db, projectId, member.user.id);
    return { owner, member, outsider, projectId };
  };

  const anonymous = async () => {
    const agent = request.agent(ctx.app);
    return { agent, csrf: await csrfToken(agent) };
  };

  describe('POST /projects', () => {
    it('401 sin sesión', async () => {
      const anon = await anonymous();
      const response = await anon.agent
        .post(PROJECTS.collection)
        .set('X-CSRF-Token', anon.csrf)
        .send({ key: newProjectKey(), name: 'Sin sesión' });
      expect(response.status).toBe(401);
      expect(errorCode(response)).toBe('UNAUTHENTICATED');
    });

    it('403 CSRF_INVALID sin token CSRF', async () => {
      const { agent } = await session();
      const response = await agent.post(PROJECTS.collection).send({ key: newProjectKey(), name: 'Sin CSRF' });
      expect(response.status).toBe(403);
      expect(errorCode(response)).toBe('CSRF_INVALID');
    });

    it('201: el creador es el único owner, description vacía, name recortado; sin _id ni __v', async () => {
      const { agent, csrf, user } = await session();
      const key = newProjectKey();
      const response = await agent
        .post(PROJECTS.collection)
        .set('X-CSRF-Token', csrf)
        .send({ key, name: '  Proyecto nuevo  ' })
        .expect(201);
      const body = project(response);
      expect(body).toMatchObject({ key, name: 'Proyecto nuevo', description: '', createdBy: user.id, archived: false });
      expect(body.members).toEqual([{ userId: user.id, name: user.name, role: 'owner', email: user.email }]);
      expect(response.text).not.toMatch(/"_id"|"__v"/);
    });

    it.each([
      ['key en minúsculas', { key: 'abc', name: 'Válido' }],
      ['key de 7 letras', { key: 'ABCDEFG', name: 'Válido' }],
      ['key de 1 letra', { key: 'A', name: 'Válido' }],
      ['key con espacios', { key: ' AB', name: 'Válido' }],
      ['key con dígitos', { key: 'AB1', name: 'Válido' }],
      ['name corto tras recortar', { key: 'NAMEA', name: '  ab  ' }],
      ['name de 101', { key: 'NAMEB', name: 'x'.repeat(101) }],
      ['description de 2001', { key: 'DESCA', name: 'Válido', description: 'x'.repeat(2001) }],
      ['sin name', { key: 'NONAME' }],
      ['clave desconocida', { key: 'EXTRA', name: 'Válido', archived: true }],
      ['members', { key: 'MEMBS', name: 'Válido', members: [] }],
      ['clave con $', { key: 'DOLAR', name: 'Válido', $set: { archived: true } }],
      ['clave con punto', { key: 'PUNTO', name: 'Válido', 'members.role': 'owner' }],
    ])('400 VALIDATION_ERROR: %s', async (_case, body) => {
      const { agent, csrf } = await session();
      const response = await agent.post(PROJECTS.collection).set('X-CSRF-Token', csrf).send(body);
      expect(response.status).toBe(400);
      expect(errorCode(response)).toBe('VALIDATION_ERROR');
    });

    it('400 con query desconocida', async () => {
      const { agent, csrf } = await session();
      const response = await agent
        .post(`${PROJECTS.collection}?$where=1`)
        .set('X-CSRF-Token', csrf)
        .send({ key: newProjectKey(), name: 'Válido' });
      expect(response.status).toBe(400);
    });

    it('409 PROJECT_KEY_TAKEN con una key existente, también de otro usuario', async () => {
      const first = await session();
      const second = await session();
      const key = newProjectKey();
      await first.agent.post(PROJECTS.collection).set('X-CSRF-Token', first.csrf).send({ key, name: 'Primero' });
      const response = await second.agent
        .post(PROJECTS.collection)
        .set('X-CSRF-Token', second.csrf)
        .send({ key, name: 'Segundo' });
      expect(response.status).toBe(409);
      expect(errorCode(response)).toBe('PROJECT_KEY_TAKEN');
    });

    it('REQ-Z09: superar la cuota (inyectada a 3) da 422 QUOTA_EXCEEDED; cuenta también pertenencias', async () => {
      const { agent, csrf, user } = await session();
      const other = await insertUser(db);
      const joined = await insertProject(db, { ownerId: other.id });
      await addMember(db, joined, user.id);
      for (let i = 0; i < 2; i += 1) {
        await agent
          .post(PROJECTS.collection)
          .set('X-CSRF-Token', csrf)
          .send({ key: newProjectKey(), name: `Proyecto ${i}` })
          .expect(201);
      }
      const response = await agent
        .post(PROJECTS.collection)
        .set('X-CSRF-Token', csrf)
        .send({ key: newProjectKey(), name: 'Uno de más' });
      expect(response.status).toBe(422);
      expect(errorCode(response)).toBe('QUOTA_EXCEEDED');
    });
  });

  describe('GET /projects', () => {
    it('401 sin sesión', async () => {
      const response = await request(ctx.app).get(PROJECTS.collection);
      expect(response.status).toBe(401);
    });

    it('solo los proyectos del actor, con archivados y members, en orden -createdAt; meta y paginación', async () => {
      const { agent, user } = await session();
      const other = await insertUser(db);
      const old = await insertProject(db, { ownerId: user.id, createdAt: new Date('2026-12-01T00:00:00Z') });
      const archived = await insertProject(db, {
        ownerId: other.id,
        archived: true,
        createdAt: new Date('2026-12-02T00:00:00Z'),
      });
      await addMember(db, archived, user.id);
      await insertProject(db, { ownerId: other.id, createdAt: new Date('2026-12-03T00:00:00Z') });

      const first = await agent.get(`${PROJECTS.collection}?page=1&pageSize=1`).expect(200);
      const page1 = projectListResponseSchema.parse(first.body);
      expect(page1.meta).toEqual({ page: 1, pageSize: 1, total: 2 });
      expect(page1.data.map((item) => item.id)).toEqual([archived]);
      expect(page1.data[0]?.archived).toBe(true);
      expect(page1.data[0]?.members).toHaveLength(2);

      const second = projectListResponseSchema.parse(
        (await agent.get(`${PROJECTS.collection}?page=2&pageSize=1`)).body,
      );
      expect(second.data.map((item) => item.id)).toEqual([old]);

      const defaults = projectListResponseSchema.parse((await agent.get(PROJECTS.collection).expect(200)).body);
      expect(defaults.meta).toEqual({ page: 1, pageSize: 20, total: 2 });
    });

    it.each([
      ['page=0', 'page=0'],
      ['page=1001', 'page=1001'],
      ['pageSize=0', 'pageSize=0'],
      ['pageSize=101', 'pageSize=101'],
      ['page no numérico', 'page=uno'],
      ['page decimal', 'page=1.5'],
      ['page repetido', 'page=1&page=2'],
      ['operador $', 'page[$gt]=1'],
      ['clave con $', '$where=1'],
      ['clave con punto', 'members.userId=1'],
      ['filtro desconocido', 'archived=true'],
    ])('400 VALIDATION_ERROR: %s', async (_case, query) => {
      const { agent } = await session();
      const response = await agent.get(`${PROJECTS.collection}?${query}`);
      expect(response.status).toBe(400);
      expect(errorCode(response)).toBe('VALIDATION_ERROR');
    });
  });

  describe('rutas /projects/:projectId', () => {
    const routes = [
      { name: 'GET', send: (s: { agent: Agent; csrf: string }, id: string) => s.agent.get(PROJECTS.project(id)) },
      {
        name: 'PATCH',
        send: (s: { agent: Agent; csrf: string }, id: string) =>
          s.agent.patch(PROJECTS.project(id)).set('X-CSRF-Token', s.csrf).send({ name: 'Nombre cambiado' }),
      },
      {
        name: 'archive',
        send: (s: { agent: Agent; csrf: string }, id: string) =>
          s.agent.post(PROJECTS.archive(id)).set('X-CSRF-Token', s.csrf),
      },
      {
        name: 'unarchive',
        send: (s: { agent: Agent; csrf: string }, id: string) =>
          s.agent.post(PROJECTS.unarchive(id)).set('X-CSRF-Token', s.csrf),
      },
    ] as const;

    it.each(routes)('$name: 401 sin sesión', async ({ send }) => {
      const { projectId } = await scenario();
      const response = await send(await anonymous(), projectId);
      expect(response.status).toBe(401);
      expect(errorCode(response)).toBe('UNAUTHENTICATED');
    });

    it.each(routes)(
      '$name: un no miembro recibe 404 con el mismo cuerpo que un ID inexistente (salvo requestId)',
      async ({ send }) => {
        const { outsider, projectId } = await scenario();
        const foreign = await send(outsider, projectId);
        const missing = await send(outsider, new ObjectId().toHexString());
        expect(foreign.status).toBe(404);
        expect(missing.status).toBe(404);
        expect(withoutRequestId(foreign)).toEqual(withoutRequestId(missing));
        expect(withoutRequestId(foreign)).toEqual({
          code: 'PROJECT_NOT_FOUND',
          message: 'El proyecto no existe',
          details: [],
        });
        expect(foreign.headers['content-type']).toBe(missing.headers['content-type']);
      },
    );

    it.each(routes)('$name: un ID mal formado da 400 antes del guard', async ({ send }) => {
      const { owner } = await scenario();
      for (const bad of ['123', 'G'.repeat(24), 'A'.repeat(24), `${'a'.repeat(24)}0`]) {
        const response = await send(owner, bad);
        expect(response.status, bad).toBe(400);
        expect(errorCode(response)).toBe('VALIDATION_ERROR');
      }
    });

    it.each(routes.filter((route) => route.name !== 'GET'))('$name: 403 CSRF_INVALID sin token', async ({ send }) => {
      const { owner, projectId } = await scenario();
      const response = await send({ agent: owner.agent, csrf: '' }, projectId);
      expect(response.status).toBe(403);
      expect(errorCode(response)).toBe('CSRF_INVALID');
    });

    it.each(routes.filter((route) => route.name !== 'GET'))(
      '$name: un member recibe 403 FORBIDDEN y se emite abuse.forbidden',
      async ({ send }) => {
        const { member, projectId } = await scenario();
        const response = await send(member, projectId);
        expect(response.status).toBe(403);
        expect(errorCode(response)).toBe('FORBIDDEN');
        const event = ctx.events.events.findLast((candidate) => candidate.event === 'abuse.forbidden');
        expect(event).toMatchObject({ userId: member.user.id, result: 'failure', details: { projectId } });
        expect(event?.requestId).toBe(response.headers['x-request-id']);
      },
    );

    it.each(routes)('$name: 400 con query desconocida', async ({ name }) => {
      const { owner, projectId } = await scenario();
      const suffix = '?debug=1';
      const path =
        name === 'archive'
          ? PROJECTS.archive(projectId)
          : name === 'unarchive'
            ? PROJECTS.unarchive(projectId)
            : PROJECTS.project(projectId);
      const method = name === 'GET' ? 'get' : name === 'PATCH' ? 'patch' : 'post';
      const response = await owner.agent[method](`${path}${suffix}`)
        .set('X-CSRF-Token', owner.csrf)
        .send(name === 'PATCH' ? { name: 'Nombre válido' } : undefined);
      expect(response.status).toBe(400);
    });
  });

  describe('GET /projects/:projectId', () => {
    it('200 para member y owner, también archivado', async () => {
      const { owner, member, projectId } = await scenario({ archived: true });
      for (const actor of [owner, member]) {
        const body = project(await actor.agent.get(PROJECTS.project(projectId)).expect(200));
        expect(body).toMatchObject({ id: projectId, archived: true, description: 'Descripción inicial' });
      }
    });
  });

  describe('PATCH /projects/:projectId', () => {
    it('owner: 200 con name y description recortados', async () => {
      const { owner, projectId } = await scenario();
      const response = await owner.agent
        .patch(PROJECTS.project(projectId))
        .set('X-CSRF-Token', owner.csrf)
        .send({ name: '  Nombre editado ', description: '  ' })
        .expect(200);
      expect(project(response)).toMatchObject({ name: 'Nombre editado', description: '' });
    });

    it.each([
      ['ownerId', { ownerId: new ObjectId().toHexString() }],
      ['members', { members: [] }],
      ['key', { key: 'OTRA' }],
      ['archived', { archived: true }],
      ['createdBy', { createdBy: new ObjectId().toHexString() }],
      ['id', { id: new ObjectId().toHexString() }],
      ['clave con $', { $set: { archived: true } }],
      ['clave con punto', { 'members.0.role': 'owner' }],
      ['body vacío {}', {}],
      ['name corto', { name: 'ab' }],
      ['description de 2001', { description: 'x'.repeat(2001) }],
      ['name null', { name: null }],
    ])('REQ-Z03 / validación: %s da 400 y nada cambia', async (_case, body) => {
      const { owner, projectId } = await scenario();
      const response = await owner.agent
        .patch(PROJECTS.project(projectId))
        .set('X-CSRF-Token', owner.csrf)
        .send({ ...(Object.keys(body).length === 0 ? {} : { name: 'Nombre válido' }), ...body });
      expect(response.status).toBe(400);
      expect(errorCode(response)).toBe('VALIDATION_ERROR');
      const stored = await db.collection('projects').findOne({ _id: new ObjectId(projectId) });
      expect(stored?.['name']).toBe('Proyecto de prueba');
    });

    it('PATCH {} detalla el error en body', async () => {
      const { owner, projectId } = await scenario();
      const response = await owner.agent.patch(PROJECTS.project(projectId)).set('X-CSRF-Token', owner.csrf).send({});
      expect((response.body as { error: { details: unknown } }).error.details).toEqual([
        { field: 'body', message: 'Indica al menos un campo que modificar' },
      ]);
    });

    it('REQ-Z06: en un proyecto archivado da 422 PROJECT_ARCHIVED, después de 404 y 403', async () => {
      const { owner, member, outsider, projectId } = await scenario({ archived: true });
      const send = (s: Session) =>
        s.agent.patch(PROJECTS.project(projectId)).set('X-CSRF-Token', s.csrf).send({ name: 'Nombre nuevo' });
      expect((await send(outsider)).status).toBe(404);
      expect((await send(member)).status).toBe(403);
      const response = await send(owner);
      expect(response.status).toBe(422);
      expect(errorCode(response)).toBe('PROJECT_ARCHIVED');
    });
  });

  describe('archive y unarchive', () => {
    it('archivar y desarchivar: 200 con el proyecto, idempotentes, eventos solo al cambiar', async () => {
      const { owner, projectId } = await scenario();
      const before = ctx.events.events.length;
      const archived = project(
        await owner.agent.post(PROJECTS.archive(projectId)).set('X-CSRF-Token', owner.csrf).expect(200),
      );
      expect(archived.archived).toBe(true);
      ctx.clock.advance(5);
      const again = project(
        await owner.agent.post(PROJECTS.archive(projectId)).set('X-CSRF-Token', owner.csrf).expect(200),
      );
      expect(again).toEqual(archived);
      const unarchived = project(
        await owner.agent.post(PROJECTS.unarchive(projectId)).set('X-CSRF-Token', owner.csrf).expect(200),
      );
      expect(unarchived.archived).toBe(false);
      await owner.agent.post(PROJECTS.unarchive(projectId)).set('X-CSRF-Token', owner.csrf).expect(200);

      const events = ctx.events.events.slice(before);
      expect(events.map((event) => event.event)).toEqual(['project.archived', 'project.unarchived']);
      for (const event of events) {
        expect(event).toMatchObject({ userId: owner.user.id, result: 'success', details: { projectId } });
        expect(event.ip).toBeTypeOf('string');
        expect(event.requestId).toBeTypeOf('string');
        expect(JSON.stringify(event)).not.toContain('Proyecto de prueba');
        expect(JSON.stringify(event)).not.toContain('Descripción inicial');
      }
    });

    it('los eventos llegan al log sin nombre ni descripción del proyecto', async () => {
      const { owner, projectId } = await scenario();
      await owner.agent.post(PROJECTS.archive(projectId)).set('X-CSRF-Token', owner.csrf).expect(200);
      expect(ctx.logs.text).not.toContain('Descripción inicial');
    });
  });

  describe('email de los miembros (SEC-017)', () => {
    const responsesFor = async (actor: Session, projectId: string): Promise<ProjectDto[]> => {
      const list = projectListResponseSchema.parse((await actor.agent.get(PROJECTS.collection).expect(200)).body);
      const fromList = list.data.find((item) => item.id === projectId);
      if (fromList === undefined) {
        throw new Error('El proyecto no aparece en el listado');
      }
      const get = project(await actor.agent.get(PROJECTS.project(projectId)));
      const patch = project(
        await actor.agent.patch(PROJECTS.project(projectId)).set('X-CSRF-Token', actor.csrf).send({ name: 'Editado' }),
      );
      const archive = project(await actor.agent.post(PROJECTS.archive(projectId)).set('X-CSRF-Token', actor.csrf));
      const unarchive = project(await actor.agent.post(PROJECTS.unarchive(projectId)).set('X-CSRF-Token', actor.csrf));
      return [fromList, get, patch, archive, unarchive];
    };

    it('un owner ve el email de todos los miembros en las cinco respuestas', async () => {
      const { owner, member, projectId } = await scenario();
      for (const body of await responsesFor(owner, projectId)) {
        expect(body.members).toEqual([
          { userId: owner.user.id, name: owner.user.name, role: 'owner', email: owner.user.email },
          { userId: member.user.id, name: member.user.name, role: 'member', email: member.user.email },
        ]);
      }
    });

    it('un member no ve la clave email en GET /projects ni GET /projects/:projectId', async () => {
      const { owner, member, projectId } = await scenario();
      const list = projectListResponseSchema.parse((await member.agent.get(PROJECTS.collection).expect(200)).body);
      const get = project(await member.agent.get(PROJECTS.project(projectId)).expect(200));
      for (const body of [list.data.find((item) => item.id === projectId), get]) {
        expect(body?.members.map((item) => item.userId)).toEqual([owner.user.id, member.user.id]);
        for (const item of body?.members ?? []) {
          expect(Object.hasOwn(item, 'email')).toBe(false);
        }
      }
    });

    it('un member en PATCH, archive y unarchive recibe 403 sin datos de miembros', async () => {
      const { owner, member, projectId } = await scenario();
      for (const response of [
        await member.agent.patch(PROJECTS.project(projectId)).set('X-CSRF-Token', member.csrf).send({ name: 'Otro' }),
        await member.agent.post(PROJECTS.archive(projectId)).set('X-CSRF-Token', member.csrf),
        await member.agent.post(PROJECTS.unarchive(projectId)).set('X-CSRF-Token', member.csrf),
      ]) {
        expect(response.status).toBe(403);
        expect(response.text).not.toContain(owner.user.email);
        expect(response.text).not.toContain(member.user.email);
      }
    });

    it('con varios owners, cada owner ve los emails y un member no, en el mismo listado', async () => {
      const { owner, member, projectId } = await scenario();
      const coOwner = await session();
      await addMember(db, projectId, coOwner.user.id, 'owner');
      const asCoOwner = project(await coOwner.agent.get(PROJECTS.project(projectId)).expect(200));
      expect(asCoOwner.members.every((item) => typeof item.email === 'string')).toBe(true);
      const asMember = project(await member.agent.get(PROJECTS.project(projectId)).expect(200));
      expect(asMember.members.some((item) => Object.hasOwn(item, 'email'))).toBe(false);
      expect(asMember.members.map((item) => item.role)).toEqual(['owner', 'member', 'owner']);
      expect(owner.user.id).not.toBe(coOwner.user.id);
    });
  });

  describe('UserDirectory sobre auth', () => {
    it('resuelve un lote con id, name y email, sin hash ni estado', async () => {
      const a = await insertUser(db);
      const b = await insertUser(db);
      const found = await createUserLookup(db).findByIds([a.id, b.id, new ObjectId().toHexString(), 'mal']);
      expect(found.sort((x, y) => x.id.localeCompare(y.id))).toEqual(
        [
          { id: a.id, name: a.name, email: a.email },
          { id: b.id, name: b.name, email: b.email },
        ].sort((x, y) => x.id.localeCompare(y.id)),
      );
    });
  });
});
