import request, { type Response } from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DomainError } from '#src/shared/domain/DomainError.js';
import type { ErrorBody } from '#src/shared/infrastructure/http/errors/HttpError.js';
import { listRoutes, type RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';
import { REDACTED } from '#src/shared/infrastructure/logger/logger.js';
import { routeModules } from '#src/app.js';
import { createTestApp, healthy, RecordingSecurityEvents, RELAXED_RATE_LIMITS } from '../support/app.js';

const anyString = expect.any(String) as unknown;
const anyArray = expect.any(Array) as unknown;
const errorOf = (response: Response): ErrorBody['error'] => (response.body as ErrorBody).error;

class ProbeNotFoundError extends DomainError {
  readonly code = 'TASK_NOT_FOUND';
}

class ProbeUnknownCodeError extends DomainError {
  readonly code = 'SOMETHING_ELSE';
}

const INTERNAL_DETAIL = 'detalle-interno-que-no-debe-salir';

/** Rutas de prueba, declaradas en el manifiesto como cualquier módulo. */
const probe: RouteModule = {
  name: 'probe',
  routes: [
    {
      method: 'get',
      path: '/api/v1/probe/ok',
      auth: 'none',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 200 },
      handler: (_req, res) => {
        res.json({ ok: true });
      },
    },
    {
      method: 'get',
      path: '/api/v1/probe/boom',
      auth: 'none',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 500 },
      handler: () => {
        throw new Error(INTERNAL_DETAIL);
      },
    },
    {
      method: 'get',
      path: '/api/v1/probe/async-boom',
      auth: 'none',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 500 },
      handler: () => Promise.reject(new Error(INTERNAL_DETAIL)),
    },
    {
      method: 'get',
      path: '/api/v1/probe/domain',
      auth: 'none',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 404 },
      handler: () => {
        throw new ProbeNotFoundError('La tarea no existe');
      },
    },
    {
      method: 'get',
      path: '/api/v1/probe/domain-unknown',
      auth: 'none',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 500 },
      handler: () => {
        throw new ProbeUnknownCodeError(INTERNAL_DETAIL);
      },
    },
    {
      method: 'post',
      path: '/api/v1/probe/items/:itemId',
      auth: 'none',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 201 },
      jsonBody: true,
      schemas: {
        params: z.object({ itemId: z.string().regex(/^[0-9a-f]{24}$/) }).strict(),
        query: z.object({ status: z.enum(['todo', 'done']).optional() }).strict(),
        body: z.object({ title: z.string().min(3).max(200), estimate: z.number().int().min(0).optional() }).strict(),
      },
      handler: (req, res) => {
        res.status(201).json(req.validated);
      },
    },
  ],
};

const ITEM = '/api/v1/probe/items/0123456789abcdef01234567';

const expectErrorFormat = (body: unknown, code: string): void => {
  expect(body).toEqual({
    error: { code, message: anyString, details: anyArray, requestId: anyString },
  });
};

describe('tubería HTTP (plan-backend F1)', () => {
  const { app, logs } = createTestApp({ modules: [probe] });

  it('toda respuesta de /api lleva no-store, JSON y CSP default-src none, sin HSTS ni X-Powered-By', async () => {
    for (const path of ['/api/v1/health', '/api/v1/probe/ok', '/api/v1/no-existe', '/api/v1/probe/boom', '/health']) {
      const response = await request(app).get(path);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['content-type']).toMatch(/^application\/json/);
      expect(response.headers['content-security-policy']).toBe("default-src 'none'");
      expect(response.headers['strict-transport-security']).toBeUndefined();
      expect(response.headers['x-powered-by']).toBeUndefined();
      expect(response.headers['x-content-type-options']).toBe('nosniff');
    }
  });

  it('REQ-C04: un Origin ajeno no produce cabeceras Access-Control-Allow-*', async () => {
    const responses = [
      await request(app).get('/api/v1/probe/ok').set('Origin', 'https://evil.example'),
      await request(app)
        .options('/api/v1/probe/items/0123456789abcdef01234567')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'POST'),
      await request(app).get('/api/v1/health').set('Origin', 'https://evil.example'),
    ];
    for (const response of responses) {
      const corsHeaders = Object.keys(response.headers).filter((name) => name.startsWith('access-control-'));
      expect(corsHeaders).toEqual([]);
    }
  });

  it('ruta desconocida: 404 NOT_FOUND con el formato único y requestId', async () => {
    const response = await request(app).get('/api/v1/no-existe');
    expect(response.status).toBe(404);
    expectErrorFormat(response.body, 'NOT_FOUND');
    expect(errorOf(response).requestId).toBe(response.headers['x-request-id']);
  });

  it('X-Request-Id siempre lo genera el backend e ignora el de la petición (D-39)', async () => {
    const first = await request(app).get('/api/v1/probe/ok').set('X-Request-Id', 'inyectado-por-el-cliente');
    const second = await request(app).get('/api/v1/probe/ok');
    expect(first.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.headers['x-request-id']).not.toBe(second.headers['x-request-id']);
  });

  it.each(['/api/v1/probe/boom', '/api/v1/probe/async-boom', '/api/v1/probe/domain-unknown'])(
    'error no controlado en %s: 500 sin pila ni mensaje interno',
    async (path) => {
      const response = await request(app).get(path);
      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Error interno del servidor',
          details: [],
          requestId: response.headers['x-request-id'],
        },
      });
      expect(response.text).not.toContain(INTERNAL_DETAIL);
      expect(response.text).not.toMatch(/at .*\.ts/);
      // El detalle sí queda en el log, con el requestId.
      const logged = logs
        .entries()
        .find(
          (entry) => entry['msg'] === 'Error no controlado' && entry['requestId'] === response.headers['x-request-id'],
        );
      expect(JSON.stringify(logged)).toContain(INTERNAL_DETAIL);
    },
  );

  it('un DomainError con código de §8.3 se mapea a su estado', async () => {
    const response = await request(app).get('/api/v1/probe/domain');
    expect(response.status).toBe(404);
    expect(errorOf(response)).toMatchObject({ code: 'TASK_NOT_FOUND', message: 'La tarea no existe', details: [] });
  });

  it('JSON mal formado: 400 VALIDATION_ERROR', async () => {
    const response = await request(app).post(ITEM).set('Content-Type', 'application/json').send('{"title": ');
    expect(response.status).toBe(400);
    expectErrorFormat(response.body, 'VALIDATION_ERROR');
  });

  it('body de más de 100 KB: 413 PAYLOAD_TOO_LARGE', async () => {
    const response = await request(app)
      .post(ITEM)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ title: 'x'.repeat(101 * 1024) }));
    expect(response.status).toBe(413);
    expectErrorFormat(response.body, 'PAYLOAD_TOO_LARGE');
  });

  it('valida params, query y body, y deja el resultado en req.validated', async () => {
    const response = await request(app).post(`${ITEM}?status=done`).send({ title: 'Tarea', estimate: 3 });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      params: { itemId: '0123456789abcdef01234567' },
      query: { status: 'done' },
      body: { title: 'Tarea', estimate: 3 },
    });
  });

  it('400 con details { field, message } que nunca repiten el valor enviado', async () => {
    const sentinel = 'valor-centinela-enviado';
    const response = await request(app)
      .post(`/api/v1/probe/items/${sentinel}?status=${sentinel}`)
      .send({ title: 'x', estimate: sentinel, [sentinel]: sentinel });
    expect(response.status).toBe(400);
    expectErrorFormat(response.body, 'VALIDATION_ERROR');
    expect(response.text).not.toContain(sentinel);
    expect(errorOf(response).details).toEqual(
      expect.arrayContaining([
        { field: 'params.itemId', message: 'Formato no válido' },
        { field: 'query.status', message: 'Valor no permitido' },
        { field: 'title', message: 'Por debajo del mínimo permitido' },
        { field: 'estimate', message: 'Tipo de dato no válido' },
        { field: 'body', message: 'Contiene campos no permitidos' },
      ]),
    );
  });

  it('el analizador de query simple deja ?status[$ne]=x como clave literal, que .strict() rechaza', async () => {
    const response = await request(app).post(`${ITEM}?status[$ne]=done`).send({ title: 'Tarea' });
    expect(response.status).toBe(400);
    expect(errorOf(response).details).toEqual([{ field: 'query', message: 'Contiene campos no permitidos' }]);
  });

  it('solo acepta application/json: otro Content-Type no rellena el body', async () => {
    const response = await request(app).post(ITEM).set('Content-Type', 'text/plain').send('title=Tarea');
    expect(response.status).toBe(400);
    expect(errorOf(response).details).toEqual([{ field: 'body', message: 'Campo obligatorio' }]);
  });
});

describe('límites de tasa (plan-backend §8.5)', () => {
  it('solo los health checks quedan fuera de todo límite de tasa (D-45)', () => {
    const routes = listRoutes(routeModules({ health: healthy, modules: [probe] }));
    expect(routes.filter((r) => r.rateLimit === 'none').map((r) => `${r.method.toUpperCase()} ${r.path}`)).toEqual([
      'GET /health',
      'GET /api/v1/health',
    ]);
  });

  const limited = () => {
    const securityEvents = new RecordingSecurityEvents();
    const { app, logs } = createTestApp({
      modules: [probe],
      securityEvents,
      rateLimits: { ...RELAXED_RATE_LIMITS, anonymous: { windowMs: 60_000, limit: 2 } },
    });
    return { app, securityEvents, logs };
  };

  it('sin sesión limita por IP y responde 429 RATE_LIMITED con Retry-After y evento', async () => {
    const { app, securityEvents } = limited();
    expect((await request(app).get('/api/v1/probe/ok')).status).toBe(200);
    expect((await request(app).get('/api/v1/no-existe')).status).toBe(404);
    const response = await request(app).get('/api/v1/probe/ok');
    expect(response.status).toBe(429);
    expectErrorFormat(response.body, 'RATE_LIMITED');
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(securityEvents.events).toEqual([
      {
        event: 'abuse.rate_limited',
        userId: null,
        ip: anyString,
        requestId: response.headers['x-request-id'],
        result: 'failure',
        details: { limiter: 'anonymous' },
      },
    ]);
  });

  it('los health checks no cuentan ni se limitan (D-45)', async () => {
    const { app } = limited();
    for (let i = 0; i < 5; i += 1) {
      expect((await request(app).get('/health')).status).toBe(200);
      expect((await request(app).get('/api/v1/health')).status).toBe(200);
    }
    expect((await request(app).get('/api/v1/probe/ok')).status).toBe(200);
    expect((await request(app).get('/api/v1/probe/ok')).status).toBe(200);
    expect((await request(app).get('/api/v1/probe/ok')).status).toBe(429);
    expect((await request(app).get('/health')).status).toBe(200);
  });

  it('con TRUST_PROXY=1 cuenta por la IP de X-Forwarded-For que fija el proxy (B9)', async () => {
    const { app } = limited();
    const from = (ip: string) => request(app).get('/api/v1/probe/ok').set('X-Forwarded-For', ip);
    expect((await from('203.0.113.1')).status).toBe(200);
    expect((await from('203.0.113.1')).status).toBe(200);
    expect((await from('203.0.113.1')).status).toBe(429);
    expect((await from('203.0.113.2')).status).toBe(200);
  });

  it('la configuración de los limitadores no genera avisos de express-rate-limit', async () => {
    const { app, logs } = limited();
    await request(app).get('/api/v1/probe/ok');
    expect(logs.text).not.toContain('ERR_ERL_');
  });
});

describe('registro de peticiones (REQ-I08)', () => {
  it('no escribe en el log cookies, token CSRF, Authorization ni contraseñas', async () => {
    const { app, logs, logger } = createTestApp({ modules: [probe] });
    const sentinels = {
      cookie: 'centinela-cookie-0001',
      csrf: 'centinela-csrf-0002',
      authorization: 'centinela-authorization-0003',
      password: 'centinela-password-0004',
      currentPassword: 'centinela-current-0005',
      newPassword: 'centinela-new-0006',
      passwordHash: 'centinela-hash-0007',
    };
    await request(app)
      .post(ITEM)
      .set('Cookie', `access_token=${sentinels.cookie}`)
      .set('X-CSRF-Token', sentinels.csrf)
      .set('Authorization', `Bearer ${sentinels.authorization}`)
      .send({ title: 'Tarea' });
    logger.info({ password: sentinels.password, body: { currentPassword: sentinels.currentPassword } }, 'prueba');
    logger.info(
      { data: { user: { newPassword: sentinels.newPassword, passwordHash: sentinels.passwordHash } } },
      'prueba',
    );

    // El log de la petición existe y lleva las cabeceras redactadas.
    const requestLog = logs.entries().find((entry) => entry['msg'] === 'request completed');
    expect(requestLog).toMatchObject({
      req: { headers: { cookie: REDACTED, 'x-csrf-token': REDACTED, authorization: REDACTED } },
      ip: anyString,
    });
    for (const sentinel of Object.values(sentinels)) {
      expect(logs.text).not.toContain(sentinel);
    }
  });
});
