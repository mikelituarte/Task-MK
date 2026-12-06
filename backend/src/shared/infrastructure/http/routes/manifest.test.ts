import { describe, expect, it } from 'vitest';

import {
  buildRouter,
  type RouteDefinition,
  type RouteModule,
} from '#src/shared/infrastructure/http/routes/manifest.js';

const route = (overrides: Partial<RouteDefinition>): RouteDefinition => ({
  method: 'post',
  path: '/api/v1/x',
  auth: 'none',
  csrf: 'none',
  rateLimit: 'general',
  matrix: { anonymous: 200 },
  handler: (_req, res) => {
    res.end();
  },
  ...overrides,
});

const moduleWith = (...routes: RouteDefinition[]): RouteModule[] => [{ name: 'x', routes }];
const all = () => true;

describe('manifiesto de rutas (D-43)', () => {
  it('no monta una ruta si falta su guard: autenticación, CSRF o límite específico', () => {
    expect(() => buildRouter(moduleWith(route({ auth: 'session' })), {}, all)).toThrow(/guard de autenticación/);
    expect(() => buildRouter(moduleWith(route({ csrf: 'session' })), {}, all)).toThrow(/guard de CSRF "session"/);
    expect(() => buildRouter(moduleWith(route({ rateLimit: 'auth-strict' })), {}, all)).toThrow(/límite "auth-strict"/);
  });

  it('rechaza rutas duplicadas', () => {
    expect(() => buildRouter(moduleWith(route({}), route({})), {}, all)).toThrow(/duplicada/);
  });
});
