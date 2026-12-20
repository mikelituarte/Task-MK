import type { Express } from 'express';
import type { Db } from 'mongodb';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { routeModules } from '#src/app.js';
import { listRoutes, type MatrixRow, type RouteDefinition } from '#src/shared/infrastructure/http/routes/manifest.js';
import { healthy } from '../support/app.js';
import {
  createAuthTestApp,
  csrfToken,
  insertUser,
  login,
  type Agent,
  type AuthTestApp,
  type TestUser,
  newEmail,
  testAdministration,
  tokenFromLink,
} from '../support/auth.js';
import { migratedDatabase, startMongo, type TestMongo } from '../support/mongo.js';
import { addMember, insertInvitation, insertProject, newProjectKey } from '../support/projects.js';
import { insertTask } from '../support/tasks.js';

/**
 * Matriz de autorización (plan-backend §7, REQ-Z01) y arnés de REQ-Z02: el test se genera
 * desde el manifiesto de rutas. Una ruta sin escenario aquí hace fallar el test.
 *
 * Cada columna se prueba con una petición válida en todo lo demás (CSRF del actor, body
 * válido), de modo que el estado refleja solo la autorización.
 */

type Column = keyof MatrixRow;

interface Actor {
  agent: Agent;
  csrf: string;
  user: TestUser | null;
}

interface Scenario {
  body?: (actor: Actor) => object | Promise<object>;
  /** El proyecto de la ruta se crea archivado (desarchivar). */
  archived?: boolean;
}

/** Escenarios por ruta (`MÉTODO ruta`). Añadir una ruta exige añadir aquí su escenario. */
const SCENARIOS: Readonly<Record<string, Scenario>> = {
  'GET /health': {},
  'GET /api/v1/health': {},
  'GET /api/v1/auth/csrf': {},
  'POST /api/v1/auth/login': {
    body: (actor) => ({
      email: actor.user?.email ?? MATRIX_USER.email,
      password: actor.user?.password ?? MATRIX_USER.password,
    }),
  },
  'POST /api/v1/auth/refresh': {},
  'POST /api/v1/auth/logout': {},
  'GET /api/v1/auth/me': {},
  'POST /api/v1/auth/register': {
    body: async () => ({ token: await inviteToken(), name: 'Persona Matriz', password: 'contrasena-de-la-matriz' }),
  },
  'POST /api/v1/auth/register/preview': { body: async () => ({ token: await inviteToken() }) },
  'POST /api/v1/auth/password': {
    body: (actor) => ({
      currentPassword: actor.user?.password ?? 'sin-sesion',
      newPassword: 'contrasena-nueva-matriz',
    }),
  },
  'POST /api/v1/auth/password/reset': {
    body: async () => ({ token: await resetToken(), password: 'contrasena-recuperada-matriz' }),
  },
  'POST /api/v1/auth/sessions/revoke-all': {},
  'GET /api/v1/projects': {},
  'POST /api/v1/projects': { body: () => ({ key: newProjectKey(), name: 'Proyecto de la matriz' }) },
  'GET /api/v1/projects/:projectId': {},
  'PATCH /api/v1/projects/:projectId': { body: () => ({ name: 'Nombre desde la matriz' }) },
  'POST /api/v1/projects/:projectId/archive': {},
  'POST /api/v1/projects/:projectId/unarchive': { archived: true },
  'POST /api/v1/projects/:projectId/invitations': {
    body: () => ({ email: newEmail('matriz-invitado'), role: 'member' }),
  },
  'GET /api/v1/projects/:projectId/invitations': {},
  'DELETE /api/v1/projects/:projectId/invitations/:invitationId': {},
  'GET /api/v1/invitations': {},
  'POST /api/v1/invitations/:invitationId/accept': {},
  'POST /api/v1/invitations/:invitationId/decline': {},
  'DELETE /api/v1/projects/:projectId/members/me': {},
  'PATCH /api/v1/projects/:projectId/members/:userId': { body: () => ({ role: 'owner' }) },
  'DELETE /api/v1/projects/:projectId/members/:userId': {},
  'GET /api/v1/projects/:projectId/tasks': {},
  'POST /api/v1/projects/:projectId/tasks': { body: () => ({ title: 'Tarea de la matriz', type: 'bug' }) },
  'GET /api/v1/tasks/:taskId': {},
  'PATCH /api/v1/tasks/:taskId': { body: () => ({ title: 'Título desde la matriz' }) },
  'PATCH /api/v1/tasks/:taskId/status': { body: () => ({ status: 'done' }) },
  'DELETE /api/v1/tasks/:taskId': {},
};

let DB: Db;
const inviteToken = async (): Promise<string> =>
  tokenFromLink(await testAdministration(DB).issueInviteLink.execute({ email: newEmail('matriz') }));
const resetToken = async (): Promise<string> =>
  tokenFromLink(await testAdministration(DB).issuePasswordResetLink.execute({ email: (await insertUser(DB)).email }));

/** Columnas de la matriz (plan-backend §7), con `author` desde F7. */
const SUPPORTED_COLUMNS: readonly Column[] = [
  'anonymous',
  'user',
  'invitee',
  'outsider',
  'member',
  'owner',
  'coOwner',
  'author',
];

let MATRIX_USER: TestUser;

const keyOf = (route: RouteDefinition): string => `${route.method.toUpperCase()} ${route.path}`;

/** Número de rutas registradas en Express, recorriendo los routers anidados (D-43). */
const countRegisteredRoutes = (app: Express): number => {
  interface Layer {
    route?: unknown;
    handle?: { stack?: Layer[] };
  }
  const count = (stack: Layer[]): number =>
    stack.reduce((total, layer) => total + (layer.route === undefined ? count(layer.handle?.stack ?? []) : 1), 0);
  return count((app as unknown as { router: { stack: Layer[] } }).router.stack);
};

describe('matriz de autorización (REQ-Z01, REQ-Z02)', () => {
  let mongo: TestMongo;
  let db: Db;
  let ctx: AuthTestApp;
  let routes: RouteDefinition[];

  beforeAll(async () => {
    mongo = await startMongo();
    db = await migratedDatabase(mongo);
    DB = db;
    ctx = await createAuthTestApp(db);
    MATRIX_USER = await insertUser(db);
    routes = listRoutes(routeModules({ health: healthy, modules: ctx.api.modules }));
  });

  afterAll(async () => {
    await mongo.stop();
  });

  const actorFor = async (column: Column): Promise<Actor> => {
    const agent = request.agent(ctx.app);
    if (column === 'anonymous') {
      return { agent, csrf: await csrfToken(agent), user: null };
    }
    const user = await insertUser(db);
    return { agent, csrf: await login(agent, user), user };
  };

  /**
   * Ruta con sus parámetros. `:projectId` es un proyecto nuevo por escenario: del propio actor
   * en `owner` (único `owner`), con el actor como miembro en `member` o como segundo `owner` en
   * `coOwner`, y ajeno en el resto. `:invitationId` es una invitación vigente de ese proyecto o,
   * en aceptar y rechazar, de un proyecto ajeno: para el email del actor en `invitee` y para otro
   * email en `user` y `anonymous`. `:userId` es otro miembro del proyecto.
   *
   * `outsider` es, desde F7, miembro de **otro** proyecto con sus propias tareas (REQ-Z01, Z02):
   * el 404 no se debe a que no pertenezca a ningún proyecto. `:taskId` es una tarea del proyecto
   * de la ruta creada por otro miembro, salvo en `author`, donde la creó el actor (`member`).
   */
  const pathFor = async (route: RouteDefinition, scenario: Scenario, column: Column, actor: Actor): Promise<string> => {
    if (!['projectId', 'invitationId', 'taskId'].some((param) => route.path.includes(`:${param}`))) {
      return route.path;
    }
    const ownerId = column === 'owner' && actor.user !== null ? actor.user.id : (await insertUser(db)).id;
    const projectId = await insertProject(db, { ownerId, archived: scenario.archived ?? false });
    if ((column === 'member' || column === 'coOwner' || column === 'author') && actor.user !== null) {
      await addMember(db, projectId, actor.user.id, column === 'coOwner' ? 'owner' : 'member');
    }
    if (column === 'outsider' && actor.user !== null) {
      const ownProject = await insertProject(db, { ownerId: actor.user.id });
      await insertTask(db, { projectId: ownProject, reporterId: actor.user.id });
    }
    let path = route.path.replace(':projectId', projectId);
    if (path.includes(':taskId')) {
      let reporterId = actor.user?.id ?? ownerId;
      if (column !== 'author') {
        reporterId = (await insertUser(db)).id;
        await addMember(db, projectId, reporterId);
      }
      path = path.replace(':taskId', await insertTask(db, { projectId, reporterId }));
    }
    if (path.includes(':invitationId')) {
      const email = column === 'invitee' && actor.user !== null ? actor.user.email : newEmail('matriz-ajeno');
      path = path.replace(':invitationId', await insertInvitation(db, { projectId, email, invitedBy: ownerId }));
    }
    if (path.includes(':userId')) {
      const target = await insertUser(db);
      await addMember(db, projectId, target.id);
      path = path.replace(':userId', target.id);
    }
    return path;
  };

  it('REQ-Z02: toda ruta del manifiesto tiene escenario, y Express registra exactamente esas rutas', () => {
    const missing = routes.map(keyOf).filter((key) => !(key in SCENARIOS));
    expect(missing).toEqual([]);
    const stale = Object.keys(SCENARIOS).filter((key) => !routes.some((route) => keyOf(route) === key));
    expect(stale).toEqual([]);
    expect(countRegisteredRoutes(ctx.app)).toBe(routes.length);
  });

  it('solo hay columnas soportadas', () => {
    for (const route of routes) {
      for (const column of Object.keys(route.matrix)) {
        expect(SUPPORTED_COLUMNS, `${keyOf(route)}: columna ${column}`).toContain(column);
      }
    }
  });

  it('las mutaciones declaran CSRF y las lecturas no (plan-backend F3, tarea 6)', () => {
    for (const route of routes) {
      if (route.method === 'get') {
        expect(route.csrf, keyOf(route)).toBe('none');
      } else {
        expect(route.csrf, keyOf(route)).not.toBe('none');
      }
    }
  });

  it('el token anónimo solo vale en login, register, password/reset y register/preview (D-01, D-06)', () => {
    const allowed = new Set([
      'POST /api/v1/auth/login',
      'POST /api/v1/auth/register',
      'POST /api/v1/auth/password/reset',
      'POST /api/v1/auth/register/preview',
    ]);
    for (const route of routes.filter((candidate) => candidate.csrf === 'anonymous')) {
      expect(allowed.has(keyOf(route)), keyOf(route)).toBe(true);
    }
  });

  it('REQ-Z01: cada ruta responde lo que declara su fila para cada columna', async () => {
    const results: string[] = [];
    for (const route of routes) {
      const scenario = SCENARIOS[keyOf(route)] ?? {};
      for (const column of SUPPORTED_COLUMNS) {
        const expected = route.matrix[column];
        if (expected === undefined) {
          continue;
        }
        const actor = await actorFor(column);
        let pending = actor.agent[route.method](await pathFor(route, scenario, column, actor));
        if (route.method !== 'get') {
          pending = pending.set('X-CSRF-Token', actor.csrf);
        }
        const response = await (scenario.body === undefined ? pending : pending.send(await scenario.body(actor)));
        results.push(
          `${keyOf(route)} [${column}] → ${response.status}${response.status === expected ? '' : ` (esperado ${expected})`}`,
        );
      }
    }
    expect(results.filter((line) => line.includes('esperado'))).toEqual([]);
    expect(results.length).toBeGreaterThan(0);
  }, 60_000);
});
