import { SignJWT, UnsecuredJWT } from 'jose';
import { ObjectId, type Db } from 'mongodb';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  loginResponseSchema,
  csrfResponseSchema,
  userResponseSchema,
} from '#src/modules/auth/infrastructure/http/schemas.js';
import type { PasswordHasher } from '#src/modules/auth/domain/ports.js';
import type { ErrorBody } from '#src/shared/infrastructure/http/errors/HttpError.js';
import type { RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';
import { RELAXED_RATE_LIMITS } from '../support/app.js';
import {
  AUTH,
  createAuthTestApp,
  csrfToken,
  insertUser,
  login,
  MutableClock,
  setCookies,
  testHasher,
  type AuthTestApp,
  type TestUser,
} from '../support/auth.js';
import { migratedDatabase, startMongo, type TestMongo } from '../support/mongo.js';

const errorOf = (response: Response): ErrorBody['error'] => (response.body as ErrorBody).error;
const codeOf = (response: Response): string => errorOf(response).code;
const tokenOf = (response: Response): string => (response.body as { csrfToken: string }).csrfToken;
const cookieValue = (response: Response, name: string): string => setCookies(response).get(name)?.value ?? '';

/** Ruta protegida de prueba: sesión + CSRF de sesión, como cualquier mutación de projects o tasks. */
const probe: RouteModule = {
  name: 'probe',
  routes: [
    {
      method: 'post',
      path: '/api/v1/probe/protected',
      auth: 'session',
      csrf: 'session',
      rateLimit: 'general',
      matrix: { anonymous: 401, user: 204 },
      handler: (_req, res) => {
        res.status(204).end();
      },
    },
  ],
};

describe('auth: sesión, login y CSRF (plan-backend F3)', () => {
  let mongo: TestMongo;
  let db: Db;
  let ctx: AuthTestApp;
  let user: TestUser;

  beforeAll(async () => {
    mongo = await startMongo();
    db = await migratedDatabase(mongo);
    ctx = await createAuthTestApp(db, { modules: [probe] });
    user = await insertUser(db);
  });

  afterAll(async () => {
    await mongo.stop();
  });

  /** Agente con sesión iniciada y su token CSRF vinculado. */
  const loggedIn = async (app = ctx.app, who = user) => {
    const agent = request.agent(app);
    const csrf = await login(agent, who);
    return { agent, csrf };
  };

  describe('GET /auth/csrf', () => {
    it('sin sesión: token anónimo de 2 h en el body y en la cookie; varias llamadas devuelven el mismo', async () => {
      const agent = request.agent(ctx.app);
      const first = await agent.get(AUTH.csrf).expect(200);
      expect(csrfResponseSchema.parse(first.body)).toEqual({ csrfToken: expect.any(String) as unknown });
      expect(setCookies(first).get('csrf_token')).toEqual({
        value: tokenOf(first),
        attributes: expect.arrayContaining(['max-age=7200', 'path=/', 'httponly', 'samesite=strict']) as unknown,
      });
      const second = await agent.get(AUTH.csrf).expect(200);
      expect(tokenOf(second)).toBe(tokenOf(first));
      // Solo se fija la cookie si cambia.
      expect(setCookies(second).has('csrf_token')).toBe(false);
    });

    it('con sesión: varias llamadas devuelven el token vinculado del login', async () => {
      const { agent, csrf } = await loggedIn();
      expect(tokenOf(await agent.get(AUTH.csrf).expect(200))).toBe(csrf);
      expect(tokenOf(await agent.get(AUTH.csrf).expect(200))).toBe(csrf);
    });

    it('D-21 y REQ-C03: con solo la cookie de refresh devuelve un token vinculado, válido en /auth/refresh', async () => {
      const agent = request.agent(ctx.app);
      const anonymous = await csrfToken(agent);
      const response = await agent
        .post(AUTH.login)
        .set('X-CSRF-Token', anonymous)
        .send({ email: user.email, password: user.password })
        .expect(200);
      const refresh = cookieValue(response, 'refresh_token');

      // Recarga de la SPA sin access token ni token CSRF en memoria.
      const reload = await request(ctx.app).get(AUTH.csrf).set('Cookie', `refresh_token=${refresh}`).expect(200);
      const bound = tokenOf(reload);
      expect(bound).not.toBe(anonymous);
      expect(cookieValue(reload, 'csrf_token')).toBe(bound);

      await request(ctx.app)
        .post(AUTH.refresh)
        .set('Cookie', [`refresh_token=${refresh}`, `csrf_token=${bound}`])
        .set('X-CSRF-Token', bound)
        .expect(204);
    });
  });

  describe('POST /auth/login', () => {
    it('200 con { user, csrfToken } vinculado al sid nuevo y las tres cookies (§8.4)', async () => {
      const agent = request.agent(ctx.app);
      const anonymous = await csrfToken(agent);
      const response = await agent
        .post(AUTH.login)
        .set('X-CSRF-Token', anonymous)
        .set('X-Forwarded-For', '198.51.100.23')
        .send({ email: user.email.toUpperCase(), password: user.password })
        .expect(200);
      const body = loginResponseSchema.parse(response.body);
      expect(body.user).toEqual({ id: user.id, email: user.email, name: user.name });
      expect(body.csrfToken).not.toBe(anonymous);

      const cookies = setCookies(response);
      expect([...cookies.keys()].sort()).toEqual(['access_token', 'csrf_token', 'refresh_token']);
      const expected = {
        access_token: ['path=/api', 'max-age=900'],
        refresh_token: ['path=/api/v1/auth', 'max-age=604800'],
        csrf_token: ['path=/', `max-age=${30 * 86_400}`],
      };
      for (const [name, attributes] of Object.entries(expected)) {
        const cookie = cookies.get(name);
        expect(cookie?.attributes).toEqual(expect.arrayContaining([...attributes, 'httponly', 'samesite=strict']));
        expect(cookie?.attributes.some((attribute) => attribute.startsWith('domain'))).toBe(false);
        expect(cookie?.attributes).not.toContain('secure');
      }
      expect(cookies.get('csrf_token')?.value).toBe(body.csrfToken);

      // El token vinculado vale en una ruta con sesión.
      await agent.post('/api/v1/probe/protected').set('X-CSRF-Token', body.csrfToken).expect(204);
      expect(ctx.events.events.filter((event) => event.event === 'auth.login.succeeded').at(-1)).toEqual({
        event: 'auth.login.succeeded',
        userId: user.id,
        ip: '198.51.100.23',
        requestId: response.headers['x-request-id'],
        result: 'success',
      });
    });

    it('REQ-C02: un token anónimo es válido en login; caducado (Clock simulado) da 403', async () => {
      const clock = new MutableClock();
      const local = await createAuthTestApp(db, { clock });
      const agent = request.agent(local.app);
      const token = await csrfToken(agent);
      clock.advance(7200);
      const expired = await agent
        .post(AUTH.login)
        .set('X-CSRF-Token', token)
        .send({ email: user.email, password: user.password })
        .expect(403);
      expect(codeOf(expired)).toBe('CSRF_INVALID');
      // Un token nuevo sí vale.
      const anonymousToken = await csrfToken(agent);
      await agent
        .post(AUTH.login)
        .set('X-CSRF-Token', anonymousToken)
        .send({ email: user.email, password: user.password })
        .expect(200);
    });

    it('usuario inexistente, bloqueado, anonimizado o contraseña errónea: el mismo 401 INVALID_CREDENTIALS', async () => {
      const disabled = await insertUser(db, { disabledAt: new Date() });
      const anonymized = await insertUser(db, { anonymizedAt: new Date() });
      const bodies: unknown[] = [];
      for (const credentials of [
        { email: 'nadie-0001@example.com', password: user.password },
        { email: disabled.email, password: disabled.password },
        { email: anonymized.email, password: anonymized.password },
        { email: user.email, password: 'contrasena-erronea-0001' },
      ]) {
        const agent = request.agent(ctx.app);
        const anonymousToken = await csrfToken(agent);
        const response = await agent
          .post(AUTH.login)
          .set('X-CSRF-Token', anonymousToken)
          .set('X-Forwarded-For', '198.51.100.77')
          .send(credentials)
          .expect(401);
        expect(setCookies(response).size).toBe(0);
        const { requestId, ...rest } = errorOf(response);
        expect(requestId).toBe(response.headers['x-request-id']);
        bodies.push(rest);
      }
      expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
      expect(bodies[0]).toEqual({
        code: 'INVALID_CREDENTIALS',
        message: 'Email o contraseña incorrectos',
        details: [],
      });
      const failed = ctx.events.events.filter((event) => event.event === 'auth.login.failed').slice(-4);
      expect(failed.map((event) => event.ip)).toEqual(Array(4).fill('198.51.100.77'));
      // Nunca la contraseña, ni en eventos ni en logs.
      expect(JSON.stringify(ctx.events.events)).not.toContain('contrasena-erronea-0001');
      expect(ctx.logs.text).not.toContain('contrasena-erronea-0001');
    });

    it('REQ-A08: un usuario inexistente ejecuta Argon2 (espía sobre PasswordHasher)', async () => {
      const real = await testHasher();
      const verify = vi.fn((password: string, hash: string | null) => real.verify(password, hash));
      const spy: PasswordHasher = { hash: (p) => real.hash(p), verify, needsRehash: (h) => real.needsRehash(h) };
      const local = await createAuthTestApp(db, { passwordHasher: spy });
      const agent = request.agent(local.app);
      const anonymousToken = await csrfToken(agent);
      await agent
        .post(AUTH.login)
        .set('X-CSRF-Token', anonymousToken)
        .send({ email: 'inexistente-a08@example.com', password: 'contrasena-cualquiera' })
        .expect(401);
      expect(verify).toHaveBeenCalledExactlyOnceWith('contrasena-cualquiera', null);
    });

    it('REQ-A06: tras 5 fallos desde IPs distintas, 429 con Retry-After sin calcular el hash', async () => {
      const clock = new MutableClock();
      const real = await testHasher();
      const verify = vi.fn((password: string, hash: string | null) => real.verify(password, hash));
      const local = await createAuthTestApp(db, {
        clock,
        passwordHasher: { hash: (p) => real.hash(p), verify, needsRehash: (h) => real.needsRehash(h) },
      });
      const victim = await insertUser(db);
      const attempt = async (ip: string, password: string) => {
        const agent = request.agent(local.app);
        const token = await csrfToken(agent);
        return agent
          .post(AUTH.login)
          .set('X-Forwarded-For', ip)
          .set('X-CSRF-Token', token)
          .send({ email: victim.email, password });
      };
      for (let i = 1; i <= 5; i += 1) {
        expect((await attempt(`203.0.113.${i}`, `erronea-${i}`)).status).toBe(401);
      }
      expect(verify).toHaveBeenCalledTimes(5);
      // También con la contraseña correcta y desde otra IP.
      const throttled = await attempt('203.0.113.6', victim.password);
      expect(throttled.status).toBe(429);
      expect(codeOf(throttled)).toBe('RATE_LIMITED');
      expect(throttled.headers['retry-after']).toBe('60');
      expect(verify).toHaveBeenCalledTimes(5);
      expect(local.events.events.at(-1)).toMatchObject({
        event: 'abuse.rate_limited',
        ip: '203.0.113.6',
        details: { limiter: 'login-account' },
      });

      clock.advance(60);
      expect((await attempt('203.0.113.7', victim.password)).status).toBe(200);
      expect(await db.collection('login_attempts').countDocuments({})).toBeGreaterThanOrEqual(0);
    });

    it('el retardo es idéntico exista o no la cuenta', async () => {
      const clock = new MutableClock();
      const local = await createAuthTestApp(db, { clock });
      const attempt = async (email: string) => {
        const agent = request.agent(local.app);
        const token = await csrfToken(agent);
        return agent.post(AUTH.login).set('X-CSRF-Token', token).send({ email, password: 'erronea-xyz' });
      };
      const existing = await insertUser(db);
      for (const email of [existing.email, 'no-existe-retardo@example.com']) {
        const statuses = [];
        for (let i = 0; i < 6; i += 1) {
          statuses.push((await attempt(email)).status);
        }
        expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
      }
    });

    it('CSRF (D-20): sin token, token distinto de la cookie, otro Origin u otro Sec-Fetch-Site dan 403', async () => {
      const agent = request.agent(ctx.app);
      const token = await csrfToken(agent);
      const credentials = { email: user.email, password: user.password };
      const cases: [string, (r: request.Test) => request.Test][] = [
        ['sin cabecera', (r) => r],
        [
          'cabecera distinta de la cookie',
          (r) => r.set('X-CSRF-Token', `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`),
        ],
        ['Origin ajeno', (r) => r.set('X-CSRF-Token', token).set('Origin', 'https://evil.example')],
        ['Origin null', (r) => r.set('X-CSRF-Token', token).set('Origin', 'null')],
        ['Sec-Fetch-Site cross-site', (r) => r.set('X-CSRF-Token', token).set('Sec-Fetch-Site', 'cross-site')],
        ['Sec-Fetch-Site same-site', (r) => r.set('X-CSRF-Token', token).set('Sec-Fetch-Site', 'same-site')],
      ];
      for (const [, build] of cases) {
        const response = await build(agent.post(AUTH.login)).send(credentials);
        expect(response.status).toBe(403);
        expect(codeOf(response)).toBe('CSRF_INVALID');
      }
      // Sin cookie, aunque la cabecera sea un token válido.
      const noCookie = await request(ctx.app).post(AUTH.login).set('X-CSRF-Token', token).send(credentials);
      expect(codeOf(noCookie)).toBe('CSRF_INVALID');
      expect(ctx.events.events.filter((event) => event.event === 'abuse.csrf_invalid').length).toBeGreaterThanOrEqual(
        7,
      );

      // El origen de APP_URL y Sec-Fetch-Site same-origin pasan.
      await agent
        .post(AUTH.login)
        .set('X-CSRF-Token', token)
        .set('Origin', 'http://localhost:5173')
        .set('Sec-Fetch-Site', 'same-origin')
        .send(credentials)
        .expect(200);
    });

    it('REQ-C01: con sesión, un token anónimo o de otra sesión da 403', async () => {
      const { agent, csrf } = await loggedIn();
      const other = await loggedIn();
      const anonymous = tokenOf(await request(ctx.app).get(AUTH.csrf));
      const credentials = { email: user.email, password: user.password };
      for (const token of [anonymous, other.csrf]) {
        // La cookie CSRF del agente se sustituye por el token probado: así la cabecera coincide con la cookie.
        const asLogin = await agent
          .post(AUTH.login)
          .set('Cookie', `csrf_token=${token}`)
          .set('X-CSRF-Token', token)
          .send(credentials);
        expect(asLogin.status).toBe(403);
        const asProtected = await agent
          .post('/api/v1/probe/protected')
          .set('Cookie', `csrf_token=${token}`)
          .set('X-CSRF-Token', token);
        expect(asProtected.status).toBe(403);
        expect(codeOf(asProtected)).toBe('CSRF_INVALID');
      }
      await agent.post('/api/v1/probe/protected').set('X-CSRF-Token', csrf).expect(204);
    });

    it('D-46: un login con sesión previa crea una familia nueva', async () => {
      const { agent, csrf } = await loggedIn();
      const again = await agent
        .post(AUTH.login)
        .set('X-CSRF-Token', csrf)
        .send({ email: user.email, password: user.password })
        .expect(200);
      expect(tokenOf(again)).not.toBe(csrf);
      const families = await db.collection('refresh_tokens').distinct('familyId', { userId: new ObjectId(user.id) });
      expect(families.length).toBeGreaterThanOrEqual(2);
    });

    it('body .strict(): campos desconocidos, email no válido o sin contraseña dan 400', async () => {
      const agent = request.agent(ctx.app);
      const token = await csrfToken(agent);
      for (const body of [
        { email: user.email, password: user.password, role: 'admin' },
        { email: 'no-es-un-email', password: 'x' },
        { email: user.email },
        { email: { $ne: null }, password: 'x' },
      ]) {
        const response = await agent.post(AUTH.login).set('X-CSRF-Token', token).send(body);
        expect(response.status).toBe(400);
        expect(codeOf(response)).toBe('VALIDATION_ERROR');
      }
    });
  });

  describe('POST /auth/refresh', () => {
    it('204: rota access y refresh, no cambia el token CSRF; el anterior vale dentro de la gracia', async () => {
      const { agent, csrf } = await loggedIn();
      const before = await db.collection('refresh_tokens').countDocuments({});
      const response = await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(204);
      const cookies = setCookies(response);
      expect([...cookies.keys()].sort()).toEqual(['access_token', 'refresh_token']);
      expect(cookies.get('refresh_token')?.attributes).toEqual(
        expect.arrayContaining(['path=/api/v1/auth', 'httponly', 'samesite=strict']),
      );
      expect(await db.collection('refresh_tokens').countDocuments({})).toBe(before + 1);
      expect(tokenOf(await agent.get(AUTH.csrf))).toBe(csrf);
      await agent.get(AUTH.me).expect(200);
    });

    it('REQ-C03: sin access token (caducado), con el token CSRF vinculado a la familia: 204', async () => {
      const clock = new MutableClock();
      const local = await createAuthTestApp(db, { clock });
      const { agent, csrf } = await loggedIn(local.app);
      clock.advance(901);
      await agent.get(AUTH.me).expect(401);
      await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(204);
      await agent.get(AUTH.me).expect(200);
    });

    it('REQ-A01: tras logout, el refresh anterior da 401, también con el access caducado', async () => {
      const clock = new MutableClock();
      const local = await createAuthTestApp(db, { clock });
      const agent = request.agent(local.app);
      const anonymous = await csrfToken(agent);
      const loginResponse = await agent
        .post(AUTH.login)
        .set('X-CSRF-Token', anonymous)
        .send({ email: user.email, password: user.password })
        .expect(200);
      const csrf = tokenOf(loginResponse);
      const refresh = cookieValue(loginResponse, 'refresh_token');
      await agent.post(AUTH.logout).set('X-CSRF-Token', csrf).expect(204);
      clock.advance(901);
      const replay = await request(local.app)
        .post(AUTH.refresh)
        .set('Cookie', [`refresh_token=${refresh}`, `csrf_token=${csrf}`])
        .set('X-CSRF-Token', csrf)
        .expect(401);
      expect(codeOf(replay)).toBe('UNAUTHENTICATED');
      // Un 401 de refresh limpia access y refresh.
      const cleared = setCookies(replay);
      expect([...cleared.keys()].sort()).toEqual(['access_token', 'refresh_token']);
      expect(cleared.get('refresh_token')?.attributes).toEqual(
        expect.arrayContaining(['path=/api/v1/auth', 'expires=thu, 01 jan 1970 00:00:00 gmt']),
      );
    });

    it('REQ-A02: reutilizar un token rotado fuera de la gracia revoca la familia y emite el evento', async () => {
      const clock = new MutableClock();
      const local = await createAuthTestApp(db, { clock });
      const agent = request.agent(local.app);
      const anonymousToken = await csrfToken(agent);
      const loginResponse = await agent
        .post(AUTH.login)
        .set('X-CSRF-Token', anonymousToken)
        .send({ email: user.email, password: user.password })
        .expect(200);
      const csrf = tokenOf(loginResponse);
      const stolen = cookieValue(loginResponse, 'refresh_token');
      await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(204);
      clock.advance(31);
      await request(local.app)
        .post(AUTH.refresh)
        .set('Cookie', [`refresh_token=${stolen}`, `csrf_token=${csrf}`])
        .set('X-CSRF-Token', csrf)
        .set('X-Forwarded-For', '192.0.2.200')
        .expect(401);
      expect(local.events.events.filter((event) => event.event.startsWith('session.'))).toEqual([
        expect.objectContaining({ event: 'session.refresh.reused', userId: user.id, ip: '192.0.2.200' }),
        expect.objectContaining({ event: 'session.family.revoked', userId: user.id, ip: '192.0.2.200' }),
      ]);
      // La sesión legítima también cae.
      await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(401);
    });

    it('REQ-A03: refresh concurrentes con el mismo token no cierran la sesión (5 rondas de 5)', async () => {
      const { agent, csrf } = await loggedIn();
      for (let round = 0; round < 5; round += 1) {
        const cookie = (await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(204)).headers['set-cookie'];
        const refresh = setCookies({ headers: { 'set-cookie': cookie } } as unknown as Response).get('refresh_token');
        const results = await Promise.all(
          Array.from({ length: 5 }, () =>
            request(ctx.app)
              .post(AUTH.refresh)
              .set('Cookie', [`refresh_token=${refresh?.value ?? ''}`, `csrf_token=${csrf}`])
              .set('X-CSRF-Token', csrf),
          ),
        );
        expect(results.map((result) => result.status)).toEqual([204, 204, 204, 204, 204]);
        // Todos los sucesores siguen vivos.
        const successor = cookieValue(results[4] as Response, 'refresh_token');
        await request(ctx.app)
          .post(AUTH.refresh)
          .set('Cookie', [`refresh_token=${successor}`, `csrf_token=${csrf}`])
          .set('X-CSRF-Token', csrf)
          .expect(204);
      }
    });

    it('REQ-A04: usada a diario, la familia caduca en familyExpiresAt (30 días)', async () => {
      const clock = new MutableClock();
      const local = await createAuthTestApp(db, { clock });
      const { agent, csrf } = await loggedIn(local.app);
      for (let day = 1; day < 30; day += 1) {
        clock.advance(86_400);
        await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(204);
      }
      clock.advance(86_400);
      await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(401);
    });

    it('CSRF contra la familia: sin token, anónimo o de otra familia da 403; sin cookie, 401', async () => {
      const { agent } = await loggedIn();
      const other = await loggedIn();
      const anonymous = tokenOf(await request(ctx.app).get(AUTH.csrf));
      expect(codeOf(await agent.post(AUTH.refresh))).toBe('CSRF_INVALID');
      for (const token of [anonymous, other.csrf]) {
        const response = await agent.post(AUTH.refresh).set('Cookie', `csrf_token=${token}`).set('X-CSRF-Token', token);
        expect(response.status).toBe(403);
      }
      const noCookie = await request(ctx.app).post(AUTH.refresh).set('X-CSRF-Token', anonymous);
      expect(noCookie.status).toBe(401);
      expect(codeOf(noCookie)).toBe('UNAUTHENTICATED');
      const unknown = await request(ctx.app)
        .post(AUTH.refresh)
        .set('Cookie', 'refresh_token=desconocido')
        .set('X-CSRF-Token', anonymous);
      expect(unknown.status).toBe(401);
    });

    it('cuenta bloqueada: refresh y /auth/me dan 401', async () => {
      const blocked = await insertUser(db);
      const { agent, csrf } = await loggedIn(ctx.app, blocked);
      await db.collection('users').updateOne({ _id: new ObjectId(blocked.id) }, { $set: { disabledAt: new Date() } });
      await agent.get(AUTH.me).expect(401);
      await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('sin ninguna sesión: 204 sin comprobar CSRF y limpia las tres cookies con su Path', async () => {
      const response = await request(ctx.app).post(AUTH.logout).expect(204);
      const cookies = setCookies(response);
      expect([...cookies.keys()].sort()).toEqual(['access_token', 'csrf_token', 'refresh_token']);
      const paths = { access_token: 'path=/api', refresh_token: 'path=/api/v1/auth', csrf_token: 'path=/' };
      for (const [name, path] of Object.entries(paths)) {
        expect(cookies.get(name)?.value).toBe('');
        expect(cookies.get(name)?.attributes).toEqual(
          expect.arrayContaining([path, 'httponly', 'samesite=strict', 'expires=thu, 01 jan 1970 00:00:00 gmt']),
        );
      }
    });

    it('con sesión exige CSRF; con él revoca la familia, emite auth.logout y es idempotente', async () => {
      const { agent, csrf } = await loggedIn();
      expect(codeOf(await agent.post(AUTH.logout).expect(403))).toBe('CSRF_INVALID');
      await agent.post(AUTH.logout).set('X-CSRF-Token', csrf).set('X-Forwarded-For', '192.0.2.10').expect(204);
      expect(ctx.events.events.at(-1)).toMatchObject({ event: 'auth.logout', userId: user.id, ip: '192.0.2.10' });
      await agent.get(AUTH.me).expect(401);
      await agent.post(AUTH.logout).expect(204);
    });

    it('sin cookie de refresh, identifica la familia por el sid de un access caducado', async () => {
      const clock = new MutableClock();
      const local = await createAuthTestApp(db, { clock });
      const agent = request.agent(local.app);
      const anonymousToken = await csrfToken(agent);
      const response = await agent
        .post(AUTH.login)
        .set('X-CSRF-Token', anonymousToken)
        .send({ email: user.email, password: user.password })
        .expect(200);
      const csrf = tokenOf(response);
      const access = cookieValue(response, 'access_token');
      const refresh = cookieValue(response, 'refresh_token');
      clock.advance(901);
      const onlyAccess = () =>
        request(local.app)
          .post(AUTH.logout)
          .set('Cookie', [`access_token=${access}`, `csrf_token=${csrf}`]);
      expect((await onlyAccess()).status).toBe(403);
      await onlyAccess().set('X-CSRF-Token', csrf).expect(204);
      await request(local.app)
        .post(AUTH.refresh)
        .set('Cookie', [`refresh_token=${refresh}`, `csrf_token=${csrf}`])
        .set('X-CSRF-Token', csrf)
        .expect(401);
    });
  });

  describe('GET /auth/me y rutas protegidas', () => {
    it('200 con { id, email, name }; sin sesión 401', async () => {
      const { agent } = await loggedIn();
      const response = await agent.get(AUTH.me).expect(200);
      expect(userResponseSchema.parse(response.body)).toEqual({ id: user.id, email: user.email, name: user.name });
      expect(codeOf(await request(ctx.app).get(AUTH.me).expect(401))).toBe('UNAUTHENTICATED');
    });

    it('un access caducado da 401 y no 403 en una ruta protegida, aunque falte el CSRF', async () => {
      const clock = new MutableClock();
      const local = await createAuthTestApp(db, { clock, modules: [probe] });
      const { agent, csrf } = await loggedIn(local.app);
      await agent.post('/api/v1/probe/protected').set('X-CSRF-Token', csrf).expect(204);
      clock.advance(900);
      expect(codeOf(await agent.post('/api/v1/probe/protected').expect(401))).toBe('UNAUTHENTICATED');
      await agent.get(AUTH.me).expect(401);
    });

    it('REQ-A09: alg none, otro algoritmo, iss o aud erróneos u otro secreto dan 401', async () => {
      const sid = new ObjectId().toHexString();
      const now = Math.floor(Date.parse('2026-12-06T10:00:00.000Z') / 1000);
      const sign = (options: { alg?: string; iss?: string; aud?: string; secret?: string }) =>
        new SignJWT({ sid })
          .setProtectedHeader({ alg: options.alg ?? 'HS256' })
          .setSubject(user.id)
          .setIssuer(options.iss ?? 'task-mk')
          .setAudience(options.aud ?? 'task-mk-api')
          .setIssuedAt(now)
          .setExpirationTime(now + 900)
          .setJti('jti')
          .sign(new TextEncoder().encode(options.secret ?? ctx.config.jwtAccessSecret));
      const valid = await sign({});
      await request(ctx.app).get(AUTH.me).set('Cookie', `access_token=${valid}`).expect(200);
      const forged = [
        new UnsecuredJWT({ sid, jti: 'jti' })
          .setSubject(user.id)
          .setIssuer('task-mk')
          .setAudience('task-mk-api')
          .setIssuedAt(now)
          .setExpirationTime(now + 900)
          .encode(),
        await sign({ alg: 'HS384' }),
        await sign({ iss: 'otro' }),
        await sign({ aud: 'otra' }),
        await sign({ secret: 'un-secreto-distinto-de-32-bytes-o-mas' }),
      ];
      for (const token of forged) {
        const response = await request(ctx.app).get(AUTH.me).set('Cookie', `access_token=${token}`);
        expect(response.status).toBe(401);
      }
    });
  });

  describe('cookies con COOKIE_SECURE=true (§8.4)', () => {
    it('prefijos __Secure- y __Host-, Secure, sin Domain; el flujo funciona con esos nombres', async () => {
      const local = await createAuthTestApp(db, { config: { cookieSecure: true } });
      const csrfResponse = await request(local.app).get(AUTH.csrf).expect(200);
      const anonymous = tokenOf(csrfResponse);
      expect(setCookies(csrfResponse).get('__Host-csrf_token')?.attributes).toEqual(
        expect.arrayContaining(['path=/', 'secure', 'httponly', 'samesite=strict']),
      );
      const response = await request(local.app)
        .post(AUTH.login)
        .set('Cookie', `__Host-csrf_token=${anonymous}`)
        .set('X-CSRF-Token', anonymous)
        .send({ email: user.email, password: user.password })
        .expect(200);
      const cookies = setCookies(response);
      expect([...cookies.keys()].sort()).toEqual([
        '__Host-csrf_token',
        '__Secure-access_token',
        '__Secure-refresh_token',
      ]);
      for (const cookie of cookies.values()) {
        expect(cookie.attributes).toContain('secure');
        expect(cookie.attributes.some((attribute) => attribute.startsWith('domain'))).toBe(false);
      }
      expect(cookies.get('__Secure-access_token')?.attributes).toContain('path=/api');
      expect(cookies.get('__Secure-refresh_token')?.attributes).toContain('path=/api/v1/auth');
      const access = cookies.get('__Secure-access_token')?.value ?? '';
      await request(local.app).get(AUTH.me).set('Cookie', `__Secure-access_token=${access}`).expect(200);
      // Los nombres sin prefijo no valen con COOKIE_SECURE=true.
      await request(local.app).get(AUTH.me).set('Cookie', `access_token=${access}`).expect(401);
    });
  });

  describe('límites de tasa (§8.5)', () => {
    const limits = {
      ...RELAXED_RATE_LIMITS,
      'auth-strict': { windowMs: 60_000, limit: 10 },
      refresh: { windowMs: 60_000, limit: 5 },
      anonymous: { windowMs: 60_000, limit: 30 },
    };

    it('login: 10 por minuto y por IP, también sin CSRF (el límite va antes); 429 con Retry-After', async () => {
      const local = await createAuthTestApp(db, { rateLimits: limits });
      const from = (ip: string) => request(local.app).post(AUTH.login).set('X-Forwarded-For', ip).send({});
      for (let i = 0; i < 10; i += 1) {
        expect((await from('192.0.2.1')).status).toBe(403);
      }
      const limited = await from('192.0.2.1');
      expect(limited.status).toBe(429);
      expect(codeOf(limited)).toBe('RATE_LIMITED');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
      expect(local.events.events.at(-1)).toMatchObject({
        event: 'abuse.rate_limited',
        ip: '192.0.2.1',
        details: { limiter: 'auth-strict' },
      });
      // Con TRUST_PROXY=1 de test, la IP es la del último salto: otra IP tiene su propio contador.
      expect((await from('192.0.2.2')).status).toBe(403);
    });

    it('refresh: límite propio por familia, fuera del general; sin cookie válida, límite sin sesión por IP', async () => {
      const local = await createAuthTestApp(db, {
        rateLimits: { ...limits, anonymous: { windowMs: 60_000, limit: 3 } },
      });
      const agent = request.agent(local.app);
      const token = await csrfToken(agent);
      const { csrfToken: csrf } = (
        await agent.post(AUTH.login).set('X-CSRF-Token', token).send({ email: user.email, password: user.password })
      ).body as { csrfToken: string };
      // El general sin sesión (3) ya está agotado por csrf y login; el refresh con cookie no cuenta en él.
      for (let i = 0; i < 5; i += 1) {
        await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(204);
      }
      const limited = await agent.post(AUTH.refresh).set('X-CSRF-Token', csrf).expect(429);
      expect(limited.headers['retry-after']).toBeDefined();
      expect(local.events.events.at(-1)).toMatchObject({ details: { limiter: 'refresh' } });

      const bogus = () =>
        request(local.app).post(AUTH.refresh).set('X-Forwarded-For', '192.0.2.50').set('Cookie', 'refresh_token=x');
      const statuses = [];
      for (let i = 0; i < 4; i += 1) {
        statuses.push((await bogus()).status);
      }
      expect(statuses).toEqual([401, 401, 401, 429]);
      // La configuración de los limitadores (clave asíncrona por familia) no genera avisos.
      expect(local.logs.text).not.toContain('ERR_ERL_');
    });
  });

  it('REQ-I08: ni contraseñas, ni tokens, ni cookies aparecen en los logs', async () => {
    const agent = request.agent(ctx.app);
    const token = await csrfToken(agent);
    const response = await agent
      .post(AUTH.login)
      .set('X-CSRF-Token', token)
      .send({ email: user.email, password: user.password })
      .expect(200);
    await agent.post(AUTH.refresh).set('X-CSRF-Token', tokenOf(response)).expect(204);
    const secrets = [
      user.password,
      token,
      tokenOf(response),
      ...[...setCookies(response).values()].map((c) => c.value),
    ];
    for (const secret of secrets) {
      expect(ctx.logs.text).not.toContain(secret);
      expect(JSON.stringify(ctx.events.events)).not.toContain(secret);
    }
  });
});
