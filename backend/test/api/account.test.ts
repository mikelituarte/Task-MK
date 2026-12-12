import { ObjectId, type Db } from 'mongodb';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { previewResponseSchema, registerResponseSchema } from '#src/modules/auth/infrastructure/http/schemas.js';
import type { ErrorBody } from '#src/shared/infrastructure/http/errors/HttpError.js';
import { RELAXED_RATE_LIMITS } from '../support/app.js';
import {
  ACCOUNT,
  AUTH,
  createAuthTestApp,
  csrfToken,
  insertUser,
  login,
  newEmail,
  setCookies,
  testAdministration,
  tokenFromLink,
  type Agent,
  type AuthTestApp,
} from '../support/auth.js';
import { migratedDatabase, startMongo, type TestMongo } from '../support/mongo.js';

const errorOf = (response: Response): ErrorBody['error'] => (response.body as ErrorBody).error;
const codeOf = (response: Response): string => errorOf(response).code;
const tokenOf = (response: Response): string => (response.body as { csrfToken: string }).csrfToken;

/** Contraseña válida de la longitud indicada (sin coincidir con la lista común). */
const passwordOf = (length: number): string => 'Zq7-'.concat('x'.repeat(length)).slice(0, length);
const COMMON_PASSWORD = 'passwordpassword';

describe('auth: alta, recuperación y cuenta (plan-backend F4)', () => {
  let mongo: TestMongo;
  let db: Db;
  let ctx: AuthTestApp;

  beforeAll(async () => {
    mongo = await startMongo();
    db = await migratedDatabase(mongo);
    ctx = await createAuthTestApp(db);
  });

  afterAll(async () => {
    await mongo.stop();
  });

  const admin = () => testAdministration(db);
  const invite = async (email = newEmail()) => ({
    email,
    token: tokenFromLink(await admin().issueInviteLink.execute({ email })),
  });
  const resetToken = async (email: string) => tokenFromLink(await admin().issuePasswordResetLink.execute({ email }));

  /** POST con un token CSRF anónimo pedido antes (el agente debe tener la cookie al crear la petición). */
  const anonymousPost = async (path: string, body: object, agent: Agent = request.agent(ctx.app)) => {
    const token = await csrfToken(agent);
    return agent.post(path).set('X-CSRF-Token', token).send(body);
  };

  const register = (token: string, password = passwordOf(20), name = 'Persona Nueva') =>
    anonymousPost(ACCOUNT.register, { token, name, password });

  describe('POST /auth/register/preview (D-01)', () => {
    it('200 con { email } sin consumir el token; 422 si no es válido; 403 sin CSRF', async () => {
      const { email, token } = await invite();
      for (let i = 0; i < 2; i += 1) {
        const response = await anonymousPost(ACCOUNT.preview, { token });
        expect(response.status).toBe(200);
        expect(previewResponseSchema.parse(response.body)).toEqual({ email });
      }
      const invalid = await anonymousPost(ACCOUNT.preview, { token: 'x'.repeat(43) });
      expect(invalid.status).toBe(422);
      expect(codeOf(invalid)).toBe('ACCOUNT_TOKEN_INVALID');
      expect((await request(ctx.app).post(ACCOUNT.preview).send({ token })).status).toBe(403);
      expect((await anonymousPost(ACCOUNT.preview, { token, extra: 1 })).status).toBe(400);
      // Sigue sin consumir: el alta funciona.
      expect((await register(token)).status).toBe(201);
    });
  });

  describe('POST /auth/register', () => {
    it('201 con { user, csrfToken } y las tres cookies; el email sale del token; la sesión funciona', async () => {
      const { email, token } = await invite();
      const agent = request.agent(ctx.app);
      const response = await anonymousPost(
        ACCOUNT.register,
        { token, name: '  Nueva Persona ', password: passwordOf(15) },
        agent,
      );
      expect(response.status).toBe(201);
      const body = registerResponseSchema.parse(response.body);
      expect(body.user).toEqual({ id: expect.any(String) as unknown, email, name: 'Nueva Persona' });
      expect([...setCookies(response).keys()].sort()).toEqual(['access_token', 'csrf_token', 'refresh_token']);
      expect((await agent.get(AUTH.me).expect(200)).body).toEqual(body.user);
      await agent.post(AUTH.refresh).set('X-CSRF-Token', body.csrfToken).expect(204);
      expect(ctx.events.events.filter((event) => event.event === 'auth.registered').at(-1)).toMatchObject({
        userId: body.user.id,
        result: 'success',
      });
    });

    it('enviar email en el body da 400', async () => {
      const { token } = await invite();
      const response = await anonymousPost(ACCOUNT.register, {
        token,
        name: 'Con Email',
        password: passwordOf(20),
        email: 'otra@example.com',
      });
      expect(response.status).toBe(400);
      expect(errorOf(response).details).toEqual([{ field: 'body', message: 'Contiene campos no permitidos' }]);
    });

    it('un token solo se usa una vez: de dos altas simultáneas solo una tiene éxito (3 rondas)', async () => {
      for (let round = 0; round < 3; round += 1) {
        const { token } = await invite();
        const results = await Promise.all([register(token), register(token)]);
        expect(results.map((result) => result.status).sort()).toEqual([201, 422]);
        expect(codeOf(results.find((result) => result.status === 422) as Response)).toBe('ACCOUNT_TOKEN_INVALID');
      }
    });

    it('token usado, caducado o de recuperación: 422 ACCOUNT_TOKEN_INVALID', async () => {
      const used = await invite();
      expect((await register(used.token)).status).toBe(201);
      expect(codeOf(await register(used.token))).toBe('ACCOUNT_TOKEN_INVALID');
      const existing = await insertUser(db);
      expect(codeOf(await register(await resetToken(existing.email)))).toBe('ACCOUNT_TOKEN_INVALID');
      const stale = await invite();
      await db
        .collection('account_tokens')
        .updateOne({ email: stale.email }, { $set: { expiresAt: new Date(ctx.clock.now().getTime() - 1000) } });
      expect(codeOf(await register(stale.token))).toBe('ACCOUNT_TOKEN_INVALID');
    });

    it('email ya registrado: 409 EMAIL_ALREADY_REGISTERED', async () => {
      const { email, token } = await invite();
      await insertUser(db, { email });
      const response = await register(token);
      expect(response.status).toBe(409);
      expect(codeOf(response)).toBe('EMAIL_ALREADY_REGISTERED');
    });

    it('el token en claro no está en la base de datos ni en los logs', async () => {
      const { token } = await invite();
      await anonymousPost(ACCOUNT.preview, { token });
      await register(token);
      const docs = await db.collection('account_tokens').find({}).toArray();
      expect(JSON.stringify(docs)).not.toContain(token);
      expect(docs.every((doc) => /^[0-9a-f]{64}$/.test(String(doc['tokenHash'])))).toBe(true);
      expect(ctx.logs.text).not.toContain(token);
      expect(JSON.stringify(ctx.events.events)).not.toContain(token);
    });
  });

  describe('REQ-A07: política de contraseñas en register, password y password/reset', () => {
    const NAME = 'Nombre Para Politica';
    const cases = (email: string): [string, string, number][] => [
      ['14 caracteres', passwordOf(14), 400],
      ['15 caracteres', passwordOf(15), 0],
      ['128 caracteres', passwordOf(128), 0],
      ['129 caracteres', passwordOf(129), 400],
      ['contraseña común', COMMON_PASSWORD.toUpperCase(), 400],
      ['igual al email', email.toUpperCase(), 400],
      ['igual al nombre', NAME.toLowerCase(), 400],
    ];

    it('register', async () => {
      const results: string[] = [];
      for (const [label, password, expected] of cases('politica-alta@example.com')) {
        const email = newEmail('politica');
        const { token } = await invite(email);
        // El caso «igual al email» usa el email de este token.
        const candidate = label === 'igual al email' ? email.toUpperCase() : password;
        const response = await register(token, candidate, NAME);
        results.push(`${label}: ${response.status}`);
        expect(response.status, label).toBe(expected === 0 ? 201 : expected);
        if (response.status === 400) {
          expect(errorOf(response)).toMatchObject({ code: 'VALIDATION_ERROR' });
          expect(errorOf(response).details.map((detail) => detail.field)).toEqual(['password']);
          expect(response.text).not.toContain(candidate);
        }
      }
      expect(results).toHaveLength(7);
    });

    it('password (cambio)', async () => {
      const user = await insertUser(db, { name: NAME });
      let current = user.password;
      const agent = request.agent(ctx.app);
      const csrf = await login(agent, user);
      for (const [label, password, expected] of cases(user.email)) {
        const response = await agent
          .post(ACCOUNT.password)
          .set('X-CSRF-Token', csrf)
          .send({ currentPassword: current, newPassword: password });
        expect(response.status, label).toBe(expected === 0 ? 204 : expected);
        if (response.status === 204) {
          current = password;
        } else {
          expect(errorOf(response).details.map((detail) => detail.field)).toEqual(['newPassword']);
        }
      }
    });

    it('password/reset', async () => {
      const user = await insertUser(db, { name: NAME });
      for (const [label, password, expected] of cases(user.email)) {
        const response = await anonymousPost(ACCOUNT.reset, { token: await resetToken(user.email), password });
        expect(response.status, label).toBe(expected === 0 ? 204 : expected);
        if (response.status === 400) {
          expect(errorOf(response).details.map((detail) => detail.field)).toEqual(['password']);
        }
      }
    });
  });

  describe('POST /auth/password', () => {
    it('REQ-A05: tras cambiar la contraseña, las demás familias dan 401 y la actual sigue viva', async () => {
      const user = await insertUser(db);
      const current = request.agent(ctx.app);
      const currentCsrf = await login(current, user);
      const other = request.agent(ctx.app);
      const otherCsrf = await login(other, user);
      await current
        .post(ACCOUNT.password)
        .set('X-CSRF-Token', currentCsrf)
        .set('X-Forwarded-For', '192.0.2.44')
        .send({ currentPassword: user.password, newPassword: passwordOf(30) })
        .expect(204);
      await other.post(AUTH.refresh).set('X-CSRF-Token', otherCsrf).expect(401);
      await current.post(AUTH.refresh).set('X-CSRF-Token', currentCsrf).expect(204);
      await current.get(AUTH.me).expect(200);
      expect(ctx.events.events.filter((event) => event.event === 'auth.password.changed').at(-1)).toMatchObject({
        userId: user.id,
        ip: '192.0.2.44',
      });
      // La contraseña nueva vale en login; la antigua, no.
      expect((await anonymousPost(AUTH.login, { email: user.email, password: user.password })).status).toBe(401);
      expect((await anonymousPost(AUTH.login, { email: user.email, password: passwordOf(30) })).status).toBe(200);
    });

    it('contraseña actual errónea: 422 INVALID_CURRENT_PASSWORD; sin sesión 401; sin CSRF 403', async () => {
      const user = await insertUser(db);
      const agent = request.agent(ctx.app);
      const csrf = await login(agent, user);
      const wrong = await agent
        .post(ACCOUNT.password)
        .set('X-CSRF-Token', csrf)
        .send({ currentPassword: 'no-es-la-actual', newPassword: passwordOf(20) });
      expect(wrong.status).toBe(422);
      expect(codeOf(wrong)).toBe('INVALID_CURRENT_PASSWORD');
      expect(
        (await agent.post(ACCOUNT.password).send({ currentPassword: 'x', newPassword: passwordOf(20) })).status,
      ).toBe(403);
      expect(
        (await anonymousPost(ACCOUNT.password, { currentPassword: 'x', newPassword: passwordOf(20) })).status,
      ).toBe(401);
    });
  });

  describe('POST /auth/password/reset', () => {
    it('204 sin crear sesión; revoca todas las familias; el token es de un solo uso', async () => {
      const user = await insertUser(db);
      const agent = request.agent(ctx.app);
      const csrf = await login(agent, user);
      const token = await resetToken(user.email);
      const response = await anonymousPost(ACCOUNT.reset, { token, password: passwordOf(25) });
      expect(response.status).toBe(204);
      expect(setCookies(response).size).toBe(0);
      await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(401);
      expect((await anonymousPost(AUTH.login, { email: user.email, password: passwordOf(25) })).status).toBe(200);
      expect(codeOf(await anonymousPost(ACCOUNT.reset, { token, password: passwordOf(26) }))).toBe(
        'ACCOUNT_TOKEN_INVALID',
      );
      expect(ctx.events.events.filter((event) => event.event === 'auth.password.reset').at(-1)).toMatchObject({
        userId: user.id,
      });
    });

    it('un token de alta no vale para recuperar', async () => {
      const { token } = await invite();
      expect(codeOf(await anonymousPost(ACCOUNT.reset, { token, password: passwordOf(20) }))).toBe(
        'ACCOUNT_TOKEN_INVALID',
      );
    });
  });

  describe('POST /auth/sessions/revoke-all', () => {
    it('revoca todas las sesiones, incluida la actual, y limpia las cookies (D-30)', async () => {
      const user = await insertUser(db);
      const first = request.agent(ctx.app);
      const firstCsrf = await login(first, user);
      const second = request.agent(ctx.app);
      const secondCsrf = await login(second, user);
      expect((await first.post(ACCOUNT.revokeAll)).status).toBe(403);
      const response = await first.post(ACCOUNT.revokeAll).set('X-CSRF-Token', firstCsrf).expect(204);
      expect([...setCookies(response).keys()].sort()).toEqual(['access_token', 'csrf_token', 'refresh_token']);
      await second.post(AUTH.refresh).set('X-CSRF-Token', secondCsrf).expect(401);
      await first.post(AUTH.refresh).set('X-CSRF-Token', firstCsrf).expect(401);
      expect((await request(ctx.app).post(ACCOUNT.revokeAll)).status).toBe(401);
    });
  });

  describe('disable-user y enable-user', () => {
    it('bloqueado no puede hacer login ni refresh; desbloqueado vuelve a entrar', async () => {
      const user = await insertUser(db);
      const agent = request.agent(ctx.app);
      const csrf = await login(agent, user);
      await admin().disableUser.execute({ email: user.email });
      await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(401);
      expect(codeOf(await anonymousPost(AUTH.login, { email: user.email, password: user.password }))).toBe(
        'INVALID_CREDENTIALS',
      );
      const doc = await db.collection('users').findOne({ _id: new ObjectId(user.id) });
      expect(doc?.['disabledAt']).toBeInstanceOf(Date);
      await admin().enableUser.execute({ email: user.email });
      expect((await anonymousPost(AUTH.login, { email: user.email, password: user.password })).status).toBe(200);
    });
  });

  it('límite compartido de 10/min por IP: register, preview, password/reset y login cuentan juntos', async () => {
    const local = await createAuthTestApp(db, {
      rateLimits: { ...RELAXED_RATE_LIMITS, 'auth-strict': { windowMs: 60_000, limit: 4 } },
    });
    const post = (path: string) =>
      request(local.app).post(path).set('X-Forwarded-For', '192.0.2.99').send({ token: 'x' });
    const statuses = [];
    for (const path of [ACCOUNT.preview, ACCOUNT.register, ACCOUNT.reset, AUTH.login, ACCOUNT.preview]) {
      statuses.push((await post(path)).status);
    }
    expect(statuses).toEqual([403, 403, 403, 403, 429]);
  });

  it('REQ-C02: el token anónimo vale en register; con sesión, uno anónimo da 403', async () => {
    const user = await insertUser(db);
    const agent = request.agent(ctx.app);
    await login(agent, user);
    const anonymous = tokenOf(await request(ctx.app).get(AUTH.csrf));
    const { token } = await invite();
    const withSession = await agent
      .post(ACCOUNT.register)
      .set('Cookie', `csrf_token=${anonymous}`)
      .set('X-CSRF-Token', anonymous)
      .send({ token, name: 'Con Sesion', password: passwordOf(20) });
    expect(withSession.status).toBe(403);
    expect((await register(token)).status).toBe(201);
  });
});
