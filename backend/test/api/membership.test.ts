import { ObjectId, type Db } from 'mongodb';
import type { Response } from 'supertest';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  invitationAcceptedResponseSchema,
  myInvitationListResponseSchema,
  projectInvitationListResponseSchema,
  projectResponseSchema,
} from '#src/modules/projects/infrastructure/http/schemas.js';
import { DEFAULT_RATE_LIMITS } from '#src/shared/infrastructure/http/middlewares/rateLimit.js';
import { RELAXED_RATE_LIMITS } from '../support/app.js';
import { createAuthTestApp, csrfToken, insertUser, login, newEmail, type AuthTestApp } from '../support/auth.js';
import { migratedDatabase, startMongo, type TestMongo } from '../support/mongo.js';
import {
  insertInvitation,
  insertProject,
  joinProject,
  newProjectKey,
  PROJECTS,
  type ProjectSession,
} from '../support/projects.js';

/**
 * API de invitaciones y miembros (BE-F6). La entrada a un proyecto se hace por el flujo real
 * (`joinProject`: invitar como `owner` y aceptar como invitado). Cada respuesta se valida
 * contra el esquema Zod de su DTO.
 */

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

/** Claves de query y body prohibidas (§8.2): `$…`, con `.`, desconocidas. */
const FORBIDDEN_KEYS = ['$where', 'a.b', 'desconocida'];

describe('API de invitaciones y miembros (BE-F6)', () => {
  let mongo: TestMongo;
  let db: Db;
  let ctx: AuthTestApp;

  beforeAll(async () => {
    mongo = await startMongo();
    db = await migratedDatabase(mongo);
    ctx = await createAuthTestApp(db, { memberQuota: 4 });
  });

  afterAll(async () => {
    await mongo.stop();
  });

  const session = async (app = ctx.app): Promise<ProjectSession> => {
    const agent = request.agent(app);
    const user = await insertUser(db);
    return { agent, csrf: await login(agent, user), user };
  };

  /** Proyecto con `owner` (creado por la API), `member` unido por el flujo real y un ajeno. */
  const scenario = async () => {
    const owner = await session();
    const member = await session();
    const outsider = await session();
    const created = await owner.agent
      .post(PROJECTS.collection)
      .set('X-CSRF-Token', owner.csrf)
      .send({ key: newProjectKey(), name: 'Proyecto F6' })
      .expect(201);
    const projectId = project(created).id;
    await joinProject(owner, projectId, member);
    return { owner, member, outsider, projectId };
  };

  const anonymous = async () => {
    const agent = request.agent(ctx.app);
    return { agent, csrf: await csrfToken(agent) };
  };

  const invite = (owner: ProjectSession, projectId: string, email: string, role = 'member') =>
    owner.agent.post(PROJECTS.invitations(projectId)).set('X-CSRF-Token', owner.csrf).send({ email, role });

  const myInvitations = async (who: ProjectSession) =>
    myInvitationListResponseSchema.parse((await who.agent.get(PROJECTS.myInvitations).expect(200)).body);

  const setArchived = (projectId: string, archived: boolean) =>
    db.collection('projects').updateOne({ _id: new ObjectId(projectId) }, { $set: { archived } });

  const invitationStatus = async (invitationId: string) =>
    (await db.collection('project_invitations').findOne({ _id: new ObjectId(invitationId) }))?.['status'] as
      string | undefined;

  describe('POST /projects/:projectId/invitations', () => {
    it('202 con { status: "accepted" }; crea la invitación pending con el email normalizado', async () => {
      const { owner, projectId } = await scenario();
      const email = newEmail('invitado');
      const response = await invite(owner, projectId, email.toUpperCase()).expect(202);
      expect(invitationAcceptedResponseSchema.parse(response.body)).toEqual({ status: 'accepted' });
      const docs = await db
        .collection('project_invitations')
        .find({ projectId: new ObjectId(projectId), status: 'pending' })
        .toArray();
      expect(docs.map((doc) => doc['email'] as string)).toEqual([email]);
    });

    it('respuesta neutra (SEC-014, D-42): con cuenta, sin cuenta y ya miembro, idénticas salvo X-Request-Id y Date', async () => {
      // Un owner y un proyecto por caso: así los contadores de límite empiezan igual.
      const withAccount = await scenario();
      const withoutAccount = await scenario();
      const alreadyMember = await scenario();
      const existing = await insertUser(db);
      const responses = [
        await invite(withAccount.owner, withAccount.projectId, existing.email),
        await invite(withoutAccount.owner, withoutAccount.projectId, newEmail('sin-cuenta')),
        await invite(alreadyMember.owner, alreadyMember.projectId, alreadyMember.member.user.email),
      ];
      const comparable = (response: Response) => {
        const headers = { ...response.headers } as Record<string, unknown>;
        expect(typeof headers['x-request-id']).toBe('string');
        delete headers['x-request-id'];
        delete headers['date'];
        // `pk` de RateLimit-Policy es un hash de la clave del límite, el ID del propio actor (aquí,
        // un owner distinto por caso): no depende del email invitado.
        headers['ratelimit-policy'] = String(headers['ratelimit-policy']).replace(/pk=:[^:]*:/g, 'pk=:…:');
        // `t` son los segundos hasta que se reinicia la ventana del actor: depende del reloj.
        headers['ratelimit'] = String(headers['ratelimit']).replace(/t=\d+/g, 't=…');
        return { status: response.status, body: response.body as unknown, headers };
      };
      const [first, ...rest] = responses.map(comparable);
      expect(first?.status).toBe(202);
      for (const other of rest) {
        expect(other.headers).toEqual(first?.headers);
        expect(other).toEqual(first);
      }
      // Ya miembro: no se crea nada.
      expect(
        await db.collection('project_invitations').countDocuments({ projectId: new ObjectId(alreadyMember.projectId) }),
      ).toBe(1); // la de su propia entrada, ya aceptada
    });

    it('401 sin sesión; 403 sin CSRF; 404 no miembro con el mismo cuerpo que un ID inexistente; 403 member', async () => {
      const { member, outsider, projectId } = await scenario();
      const anon = await anonymous();
      const body = { email: newEmail('x'), role: 'member' };
      const unauthenticated = await anon.agent
        .post(PROJECTS.invitations(projectId))
        .set('X-CSRF-Token', anon.csrf)
        .send(body)
        .expect(401);
      expect(errorCode(unauthenticated)).toBe('UNAUTHENTICATED');
      expect(errorCode(await outsider.agent.post(PROJECTS.invitations(projectId)).send(body).expect(403))).toBe(
        'CSRF_INVALID',
      );
      const notMember = await invite(outsider, projectId, body.email).expect(404);
      const missing = await invite(outsider, new ObjectId().toHexString(), body.email).expect(404);
      expect(withoutRequestId(notMember)).toEqual(withoutRequestId(missing));
      expect(errorCode(notMember)).toBe('PROJECT_NOT_FOUND');
      expect(errorCode(await invite(member, projectId, body.email).expect(403))).toBe('FORBIDDEN');
    });

    it('400 con body, params o query inválidos (roles fuera de lista, claves $ y con punto)', async () => {
      const { owner, projectId } = await scenario();
      const send = (path: string, body: unknown) =>
        owner.agent
          .post(path)
          .set('X-CSRF-Token', owner.csrf)
          .send(body as object);
      const path = PROJECTS.invitations(projectId);
      for (const body of [
        {},
        { email: 'no-es-email', role: 'member' },
        { email: newEmail('x'), role: 'admin' },
        { email: newEmail('x'), role: 'OWNER' },
        { email: newEmail('x') },
        { email: { $ne: null }, role: 'member' },
        ...FORBIDDEN_KEYS.map((key) => ({ email: newEmail('x'), role: 'member', [key]: 1 })),
      ]) {
        expect(errorCode(await send(path, body).expect(400)), JSON.stringify(body)).toBe('VALIDATION_ERROR');
      }
      await send(PROJECTS.invitations('no-es-un-id'), { email: newEmail('x'), role: 'member' }).expect(400);
      for (const key of FORBIDDEN_KEYS) {
        await send(`${path}?${encodeURIComponent(key)}=1`, { email: newEmail('x'), role: 'member' }).expect(400);
      }
    });

    it('422 PROJECT_ARCHIVED en archivado; 422 QUOTA_EXCEEDED con la cuota de miembros llena', async () => {
      const { owner, projectId } = await scenario();
      await setArchived(projectId, true);
      expect(errorCode(await invite(owner, projectId, newEmail('x')).expect(422))).toBe('PROJECT_ARCHIVED');
      await setArchived(projectId, false);
      // Cuota inyectada de 4: owner + member + 2.
      await joinProject(owner, projectId, await session());
      await joinProject(owner, projectId, await session());
      expect(errorCode(await invite(owner, projectId, newEmail('x')).expect(422))).toBe('QUOTA_EXCEEDED');
    });
  });

  describe('límite de invitaciones (20/h por usuario, §8.5)', () => {
    it('el intento 21 da 429 con Retry-After, cuenta los 4xx y es por usuario, no por IP', async () => {
      const limited = await createAuthTestApp(db, {
        rateLimits: { ...RELAXED_RATE_LIMITS, invitations: DEFAULT_RATE_LIMITS.invitations },
      });
      const owner = await session(limited.app);
      const other = await session(limited.app);
      const projectId = await insertProject(db, { ownerId: owner.user.id });
      const otherProject = await insertProject(db, { ownerId: other.user.id });
      const send = (who: ProjectSession, id: string, body: object, ip = '198.51.100.10') =>
        who.agent.post(PROJECTS.invitations(id)).set('X-CSRF-Token', who.csrf).set('X-Forwarded-For', ip).send(body);
      for (let i = 0; i < 10; i += 1) {
        await send(owner, projectId, { email: newEmail('lim'), role: 'member' }).expect(202);
        await send(owner, projectId, { email: 'no-es-email', role: 'member' }).expect(400);
      }
      const limitedResponse = await send(owner, projectId, { email: newEmail('lim'), role: 'member' }, '203.0.113.50');
      expect(limitedResponse.status).toBe(429);
      expect(errorCode(limitedResponse)).toBe('RATE_LIMITED');
      expect(Number(limitedResponse.headers['retry-after'])).toBeGreaterThan(0);
      expect(limited.events.events.some((event) => event.event === 'abuse.rate_limited')).toBe(true);
      // Otro usuario desde la misma IP no está limitado.
      await send(other, otherProject, { email: newEmail('lim'), role: 'member' }).expect(202);
    });
  });

  describe('GET /projects/:projectId/invitations y DELETE …/:invitationId', () => {
    it('owner: solo las vigentes, con email, paginadas; member 403; ajeno 404', async () => {
      const { owner, member, outsider, projectId } = await scenario();
      const [a, b] = [newEmail('lista'), newEmail('lista')];
      await invite(owner, projectId, a).expect(202);
      ctx.clock.advance(1);
      await invite(owner, projectId, b, 'owner').expect(202);
      await insertInvitation(db, {
        projectId,
        email: newEmail('caducada'),
        invitedBy: owner.user.id,
        expiresAt: new Date(ctx.clock.now().getTime() - 1000),
      });
      const response = await owner.agent.get(PROJECTS.invitations(projectId)).query({ pageSize: '1' }).expect(200);
      const list = projectInvitationListResponseSchema.parse(response.body);
      expect(list.meta).toEqual({ page: 1, pageSize: 1, total: 2 });
      expect(list.data[0]).toMatchObject({
        projectId,
        email: b,
        role: 'owner',
        status: 'pending',
        invitedBy: owner.user.id,
      });
      const page2 = projectInvitationListResponseSchema.parse(
        (await owner.agent.get(PROJECTS.invitations(projectId)).query({ page: '2', pageSize: '1' }).expect(200)).body,
      );
      expect(page2.data.map((invitation) => invitation.email)).toEqual([a]);
      expect(errorCode(await member.agent.get(PROJECTS.invitations(projectId)).expect(403))).toBe('FORBIDDEN');
      const notMember = await outsider.agent.get(PROJECTS.invitations(projectId)).expect(404);
      const missing = await outsider.agent.get(PROJECTS.invitations(new ObjectId().toHexString())).expect(404);
      expect(withoutRequestId(notMember)).toEqual(withoutRequestId(missing));
      for (const key of [...FORBIDDEN_KEYS, 'page[$gt]']) {
        await owner.agent.get(`${PROJECTS.invitations(projectId)}?${encodeURIComponent(key)}=1`).expect(400);
      }
      await owner.agent.get(PROJECTS.invitations(projectId)).query({ pageSize: '101' }).expect(400);
      await (await anonymous()).agent.get(PROJECTS.invitations(projectId)).expect(401);
    });

    it('cancelar: 204; luego 404; invitación de otro proyecto 404; member 403; sin CSRF 403', async () => {
      const { owner, member, outsider, projectId } = await scenario();
      const other = await scenario();
      await invite(owner, projectId, newEmail('cancel')).expect(202);
      const [invitation] = projectInvitationListResponseSchema.parse(
        (await owner.agent.get(PROJECTS.invitations(projectId)).expect(200)).body,
      ).data;
      const path = PROJECTS.invitation(projectId, invitation!.id);
      await owner.agent.delete(path).expect(403);
      expect(errorCode(await member.agent.delete(path).set('X-CSRF-Token', member.csrf).expect(403))).toBe('FORBIDDEN');
      expect(errorCode(await outsider.agent.delete(path).set('X-CSRF-Token', outsider.csrf).expect(404))).toBe(
        'PROJECT_NOT_FOUND',
      );
      const crossProject = await other.owner.agent
        .delete(PROJECTS.invitation(other.projectId, invitation!.id))
        .set('X-CSRF-Token', other.owner.csrf)
        .expect(404);
      expect(errorCode(crossProject)).toBe('INVITATION_NOT_FOUND');
      await owner.agent.delete(path).set('X-CSRF-Token', owner.csrf).expect(204);
      expect(await invitationStatus(invitation!.id)).toBe('cancelled');
      const again = await owner.agent.delete(path).set('X-CSRF-Token', owner.csrf).expect(404);
      const missing = await owner.agent
        .delete(PROJECTS.invitation(projectId, new ObjectId().toHexString()))
        .set('X-CSRF-Token', owner.csrf)
        .expect(404);
      expect(withoutRequestId(again)).toEqual(withoutRequestId(missing));
      await owner.agent
        .delete(PROJECTS.invitation(projectId, 'no-es-un-id'))
        .set('X-CSRF-Token', owner.csrf)
        .expect(400);
      await owner.agent.delete(`${path}?$where=1`).set('X-CSRF-Token', owner.csrf).expect(400);
      const anon = await anonymous();
      await anon.agent.delete(path).set('X-CSRF-Token', anon.csrf).expect(401);
    });
  });

  describe('GET /invitations, aceptar y rechazar', () => {
    it('MyInvitation: projectName, invitedByName, role y expiresAt; sin emails; 401 sin sesión', async () => {
      const { owner, projectId } = await scenario();
      const invitee = await session();
      await invite(owner, projectId, invitee.user.email, 'owner').expect(202);
      const list = await myInvitations(invitee);
      expect(list.meta.total).toBe(1);
      expect(list.data[0]).toMatchObject({ projectId, projectName: 'Proyecto F6', role: 'owner' });
      expect(list.data[0]?.invitedByName).toMatch(/^Usuario /);
      expect(JSON.stringify(list)).not.toContain('@');
      for (const key of FORBIDDEN_KEYS) {
        await invitee.agent.get(`${PROJECTS.myInvitations}?${encodeURIComponent(key)}=1`).expect(400);
      }
      await invitee.agent.get(PROJECTS.myInvitations).query({ page: '1001' }).expect(400);
      await (await anonymous()).agent.get(PROJECTS.myInvitations).expect(401);
    });

    it('una invitación no da acceso: el invitado recibe 404 y el proyecto no cambia hasta aceptar', async () => {
      const { owner, projectId } = await scenario();
      const invitee = await session();
      const before = await db.collection('projects').findOne({ _id: new ObjectId(projectId) });
      await invite(owner, projectId, invitee.user.email).expect(202);
      const denied = await invitee.agent.get(PROJECTS.project(projectId)).expect(404);
      expect(errorCode(denied)).toBe('PROJECT_NOT_FOUND');
      expect((await invitee.agent.get(PROJECTS.collection).expect(200)).body).toMatchObject({ meta: { total: 0 } });
      expect(await db.collection('projects').findOne({ _id: new ObjectId(projectId) })).toEqual(before);
      const [invitation] = (await myInvitations(invitee)).data;
      const accepted = project(
        await invitee.agent.post(PROJECTS.accept(invitation!.id)).set('X-CSRF-Token', invitee.csrf).expect(200),
      );
      expect(accepted.members.map((member) => member.userId)).toContain(invitee.user.id);
      // Como `member`, no ve emails.
      expect(accepted.members.every((member) => member.email === undefined)).toBe(true);
      await invitee.agent.get(PROJECTS.project(projectId)).expect(200);
      expect(await invitationStatus(invitation!.id)).toBe('accepted');
      expect((await myInvitations(invitee)).meta.total).toBe(0);
    });

    it('aceptar y rechazar siendo otro usuario, con ID inexistente o no vigente: 404 con el mismo cuerpo', async () => {
      const { owner, member, projectId } = await scenario();
      const invitee = await session();
      await invite(owner, projectId, invitee.user.email).expect(202);
      const [invitation] = (await myInvitations(invitee)).data;
      const post = (who: ProjectSession, path: string) => who.agent.post(path).set('X-CSRF-Token', who.csrf);
      const missingId = new ObjectId().toHexString();
      for (const route of [PROJECTS.accept, PROJECTS.decline]) {
        const otherUser = await post(member, route(invitation!.id)).expect(404);
        const missing = await post(member, route(missingId)).expect(404);
        expect(errorCode(otherUser)).toBe('INVITATION_NOT_FOUND');
        expect(withoutRequestId(otherUser)).toEqual(withoutRequestId(missing));
        await post(invitee, route('no-es-un-id')).expect(400);
        await post(invitee, `${route(invitation!.id)}?$where=1`).expect(400);
        await invitee.agent.post(route(invitation!.id)).expect(403);
        const anon = await anonymous();
        await anon.agent.post(route(invitation!.id)).set('X-CSRF-Token', anon.csrf).expect(401);
      }
      const expiredId = await insertInvitation(db, {
        projectId: await insertProject(db, { ownerId: owner.user.id }),
        email: invitee.user.email,
        invitedBy: owner.user.id,
        status: 'pending',
        expiresAt: new Date(ctx.clock.now().getTime() - 1000),
      });
      expect(withoutRequestId(await post(invitee, PROJECTS.accept(expiredId)).expect(404))).toEqual(
        withoutRequestId(await post(invitee, PROJECTS.accept(missingId)).expect(404)),
      );
      await post(invitee, PROJECTS.decline(invitation!.id)).expect(204);
      expect(await invitationStatus(invitation!.id)).toBe('declined');
      await post(invitee, PROJECTS.accept(invitation!.id)).expect(404);
    });

    it('aceptar dos veces no duplica al miembro', async () => {
      const { owner, projectId } = await scenario();
      const invitee = await session();
      const invitationId = await joinProject(owner, projectId, invitee);
      await invitee.agent.post(PROJECTS.accept(invitationId)).set('X-CSRF-Token', invitee.csrf).expect(404);
      const doc = await db.collection('projects').findOne({ _id: new ObjectId(projectId) });
      const members = (doc?.['members'] ?? []) as { userId: ObjectId }[];
      expect(members.filter((member) => member.userId.toHexString() === invitee.user.id)).toHaveLength(1);
    });

    it('cuota de miembros al aceptar: 422 QUOTA_EXCEEDED y la invitación sigue pending', async () => {
      const { owner, projectId } = await scenario();
      const late = await session();
      await invite(owner, projectId, late.user.email).expect(202);
      await joinProject(owner, projectId, await session());
      await joinProject(owner, projectId, await session());
      const [invitation] = (await myInvitations(late)).data;
      const response = await late.agent
        .post(PROJECTS.accept(invitation!.id))
        .set('X-CSRF-Token', late.csrf)
        .expect(422);
      expect(errorCode(response)).toBe('QUOTA_EXCEEDED');
      expect(await invitationStatus(invitation!.id)).toBe('pending');
    });
  });

  describe('miembros: PATCH y DELETE …/members/:userId, DELETE …/members/me', () => {
    it('cambiar rol: 200 con el Project; mismo rol 200 sin cambios; 404 MEMBER_NOT_FOUND; 403; 400', async () => {
      const { owner, member, outsider, projectId } = await scenario();
      const patch = (who: ProjectSession, userId: string, body: unknown) =>
        who.agent
          .patch(PROJECTS.member(projectId, userId))
          .set('X-CSRF-Token', who.csrf)
          .send(body as object);
      const promoted = project(await patch(owner, member.user.id, { role: 'owner' }).expect(200));
      expect(promoted.members.find((m) => m.userId === member.user.id)).toMatchObject({ role: 'owner' });
      const same = project(await patch(owner, member.user.id, { role: 'owner' }).expect(200));
      expect(same.updatedAt).toBe(promoted.updatedAt);
      expect(errorCode(await patch(owner, outsider.user.id, { role: 'owner' }).expect(404))).toBe('MEMBER_NOT_FOUND');
      const notMember = await patch(outsider, member.user.id, { role: 'member' }).expect(404);
      expect(errorCode(notMember)).toBe('PROJECT_NOT_FOUND');
      await owner.agent.patch(PROJECTS.member(projectId, member.user.id)).send({ role: 'member' }).expect(403);
      for (const body of [
        {},
        { role: 'admin' },
        { role: 'member', extra: 1 },
        { $set: { role: 'owner' } },
        { 'a.b': 1 },
      ]) {
        await patch(owner, member.user.id, body).expect(400);
      }
      await owner.agent
        .patch(PROJECTS.memberMe(projectId))
        .set('X-CSRF-Token', owner.csrf)
        .send({ role: 'member' })
        .expect(400);
      const anon = await anonymous();
      await anon.agent
        .patch(PROJECTS.member(projectId, member.user.id))
        .set('X-CSRF-Token', anon.csrf)
        .send({ role: 'member' })
        .expect(401);
      // Ahora hay dos owners: el member promovido (ya owner) degrada al original.
      const demoted = project(await patch(member, owner.user.id, { role: 'member' }).expect(200));
      expect(demoted.members.find((m) => m.userId === owner.user.id)).toMatchObject({ role: 'member' });
      expect(errorCode(await patch(owner, member.user.id, { role: 'member' }).expect(403))).toBe('FORBIDDEN');
      expect(errorCode(await patch(member, member.user.id, { role: 'member' }).expect(422))).toBe('LAST_OWNER');
    });

    it('quitar: 204; el último owner no puede quitarse (422); member 403; ajeno 404; 400 con :userId inválido', async () => {
      const { owner, member, outsider, projectId } = await scenario();
      const del = (who: ProjectSession, userId: string) =>
        who.agent.delete(PROJECTS.member(projectId, userId)).set('X-CSRF-Token', who.csrf);
      expect(errorCode(await del(member, owner.user.id).expect(403))).toBe('FORBIDDEN');
      expect(errorCode(await del(outsider, member.user.id).expect(404))).toBe('PROJECT_NOT_FOUND');
      expect(errorCode(await del(owner, owner.user.id).expect(422))).toBe('LAST_OWNER');
      await del(owner, 'no-es-un-id').expect(400);
      await owner.agent.delete(PROJECTS.member(projectId, member.user.id)).expect(403);
      await del(owner, member.user.id).expect(204);
      expect(errorCode(await del(owner, member.user.id).expect(404))).toBe('MEMBER_NOT_FOUND');
      await member.agent.get(PROJECTS.project(projectId)).expect(404);
    });

    it('abandonar: member 204; owner único 422 LAST_OWNER; con otro owner 204; ajeno 404', async () => {
      const { owner, member, outsider, projectId } = await scenario();
      const leave = (who: ProjectSession) =>
        who.agent.delete(PROJECTS.memberMe(projectId)).set('X-CSRF-Token', who.csrf);
      expect(errorCode(await leave(owner).expect(422))).toBe('LAST_OWNER');
      expect(errorCode(await leave(outsider).expect(404))).toBe('PROJECT_NOT_FOUND');
      await member.agent.delete(PROJECTS.memberMe(projectId)).expect(403);
      await member.agent
        .delete(`${PROJECTS.memberMe(projectId)}?$where=1`)
        .set('X-CSRF-Token', member.csrf)
        .expect(400);
      await leave(member).expect(204);
      await member.agent.get(PROJECTS.project(projectId)).expect(404);
      const coOwner = await session();
      await joinProject(owner, projectId, coOwner, 'owner');
      await leave(owner).expect(204);
      const anon = await anonymous();
      await anon.agent.delete(PROJECTS.memberMe(projectId)).set('X-CSRF-Token', anon.csrf).expect(401);
    });
  });

  describe('REQ-Z06: tabla de archivados (§8.2), filas de proyectos e invitaciones', () => {
    it('consultar, quitar, abandonar, cancelar y rechazar permitidos; editar, roles, invitar y aceptar 422', async () => {
      const { owner, member, projectId } = await scenario();
      const extra = await session();
      await joinProject(owner, projectId, extra);
      const pendingInvitee = await session();
      const declining = await session();
      await invite(owner, projectId, pendingInvitee.user.email).expect(202);
      await invite(owner, projectId, declining.user.email).expect(202);
      await invite(owner, projectId, newEmail('a-cancelar')).expect(202);
      const toCancel = projectInvitationListResponseSchema
        .parse((await owner.agent.get(PROJECTS.invitations(projectId)).expect(200)).body)
        .data.find((invitation) => invitation.email.startsWith('a-cancelar'))!;
      const [pendingInvitation] = (await myInvitations(pendingInvitee)).data;
      const [declineInvitation] = (await myInvitations(declining)).data;

      const archived = project(
        await owner.agent.post(PROJECTS.archive(projectId)).set('X-CSRF-Token', owner.csrf).expect(200),
      );
      expect(archived.archived).toBe(true);
      const as = (who: ProjectSession) => ({
        get: (path: string) => who.agent.get(path),
        post: (path: string, body?: object) => who.agent.post(path).set('X-CSRF-Token', who.csrf).send(body),
        patch: (path: string, body: object) => who.agent.patch(path).set('X-CSRF-Token', who.csrf).send(body),
        del: (path: string) => who.agent.delete(path).set('X-CSRF-Token', who.csrf),
      });
      const o = as(owner);

      // Permitido
      await o.get(PROJECTS.project(projectId)).expect(200);
      await as(member).get(PROJECTS.project(projectId)).expect(200);
      await o.get(PROJECTS.invitations(projectId)).expect(200);
      await o.post(PROJECTS.archive(projectId)).expect(200); // archivar de nuevo, idempotente (D-10)
      await o.del(PROJECTS.member(projectId, extra.user.id)).expect(204);
      await as(member).del(PROJECTS.memberMe(projectId)).expect(204);
      await o.del(PROJECTS.invitation(projectId, toCancel.id)).expect(204); // D-10
      await as(declining).post(PROJECTS.decline(declineInvitation!.id)).expect(204); // D-10

      // 422 PROJECT_ARCHIVED
      const rejected = [
        await o.patch(PROJECTS.project(projectId), { name: 'Nuevo nombre' }),
        await o.post(PROJECTS.invitations(projectId), { email: newEmail('x'), role: 'member' }),
        await as(pendingInvitee).post(PROJECTS.accept(pendingInvitation!.id)), // D-10
      ];
      for (const response of rejected) {
        expect(response.status).toBe(422);
        expect(errorCode(response)).toBe('PROJECT_ARCHIVED');
      }
      // Cambiar roles: necesita otro miembro; se une antes de archivar de nuevo.
      await o.post(PROJECTS.unarchive(projectId)).expect(200);
      await joinProject(owner, projectId, extra);
      await o.post(PROJECTS.archive(projectId)).expect(200);
      const roleChange = await o.patch(PROJECTS.member(projectId, extra.user.id), { role: 'owner' }).expect(422);
      expect(errorCode(roleChange)).toBe('PROJECT_ARCHIVED');
      // La invitación rechazada por archivado sigue pending y se puede aceptar al desarchivar.
      expect(await invitationStatus(pendingInvitation!.id)).toBe('pending');
      await o.post(PROJECTS.unarchive(projectId)).expect(200);
      await as(pendingInvitee).post(PROJECTS.accept(pendingInvitation!.id)).expect(200);
    });
  });

  describe('eventos (§8.9)', () => {
    it('registran IDs y nunca el email invitado ni el nombre del proyecto', async () => {
      const { owner, projectId } = await scenario();
      const invitee = await session();
      const before = ctx.events.events.length;
      const invitationId = await joinProject(owner, projectId, invitee);
      await owner.agent
        .patch(PROJECTS.member(projectId, invitee.user.id))
        .set('X-CSRF-Token', owner.csrf)
        .send({ role: 'owner' })
        .expect(200);
      await owner.agent.delete(PROJECTS.member(projectId, invitee.user.id)).set('X-CSRF-Token', owner.csrf).expect(204);
      const events = ctx.events.events.slice(before);
      expect(events.map((event) => event.event)).toEqual([
        'project.invitation.created',
        'project.invitation.accepted',
        'project.member.role_changed',
        'project.member.removed',
      ]);
      expect(events[0]).toMatchObject({
        userId: owner.user.id,
        result: 'success',
        details: { projectId, invitationId, role: 'member', renewed: false },
      });
      expect(events[1]).toMatchObject({ userId: invitee.user.id, details: { projectId, invitationId } });
      expect(events[3]).toMatchObject({ details: { projectId, targetUserId: invitee.user.id } });
      for (const event of events) {
        expect(typeof event.requestId).toBe('string');
        expect(event.ip).not.toBeNull();
      }
      const serialized = JSON.stringify(events);
      expect(serialized).not.toContain(invitee.user.email);
      expect(serialized).not.toContain('Proyecto F6');
      expect(ctx.logs.text).not.toContain(invitee.user.email);
    });
  });
});
