import type { Express } from 'express';
import { ObjectId, type Db } from 'mongodb';
import type { Response } from 'supertest';
import request from 'supertest';

import { createApp } from '#src/app.js';
import type { PasswordHasher } from '#src/modules/auth/domain/ports.js';
import { composeApi, type ApiComposition } from '#src/composition.js';
import { createAuthAdministration } from '#src/modules/auth/index.js';
import { Argon2PasswordHasher } from '#src/modules/auth/infrastructure/security/Argon2PasswordHasher.js';
import type { Clock } from '#src/shared/application/Clock.js';
import { loadConfig, type AppConfig } from '#src/shared/infrastructure/config/config.js';
import { ObjectIdGenerator } from '#src/shared/infrastructure/database/ObjectIdGenerator.js';
import type { RateLimits } from '#src/shared/infrastructure/http/middlewares/rateLimit.js';
import type { RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';
import { createLogger } from '#src/shared/infrastructure/logger/logger.js';
import { healthy, LogCapture, RecordingSecurityEvents, RELAXED_RATE_LIMITS, TEST_ENV } from './app.js';

/** Reloj que los tests mueven a mano: ningún test duerme para esperar una caducidad (§7). */
export class MutableClock implements Clock {
  private current: number;

  constructor(iso = '2026-12-06T10:00:00.000Z') {
    this.current = Date.parse(iso);
  }

  now(): Date {
    return new Date(this.current);
  }

  advance(seconds: number): void {
    this.current += seconds * 1000;
  }
}

export const TEST_CONFIG: AppConfig = loadConfig(TEST_ENV);

/** Un solo Argon2 real por proceso de test: crearlo calcula el hash ficticio. */
let sharedHasher: Promise<Argon2PasswordHasher> | undefined;
export const testHasher = (): Promise<Argon2PasswordHasher> => (sharedHasher ??= Argon2PasswordHasher.create());

export interface AuthTestOptions {
  clock?: MutableClock;
  rateLimits?: RateLimits;
  config?: Partial<AppConfig>;
  passwordHasher?: PasswordHasher;
  /** Módulos extra (por ejemplo, rutas de prueba protegidas). */
  modules?: readonly RouteModule[];
  /** Cuota de proyectos por usuario (REQ-Z09 con un valor bajo). */
  projectQuota?: number;
  /** Cuota de miembros por proyecto (REQ-Z09 con un valor bajo). */
  memberQuota?: number;
  /** Cuota de tareas por proyecto (REQ-Z09 con un valor bajo). */
  taskQuota?: number;
}

export interface AuthTestApp {
  app: Express;
  /** Módulos compuestos como en `main.ts` (auth, projects y tasks). */
  api: ApiComposition;
  clock: MutableClock;
  events: RecordingSecurityEvents;
  logs: LogCapture;
  config: AppConfig;
}

/** App completa con el módulo `auth` sobre una base de datos con las migraciones reales. */
export const createAuthTestApp = async (db: Db, options: AuthTestOptions = {}): Promise<AuthTestApp> => {
  const clock = options.clock ?? new MutableClock();
  const config: AppConfig = { ...TEST_CONFIG, ...options.config };
  const logs = new LogCapture();
  const logger = createLogger({ level: 'info', nodeEnv: 'test' }, logs);
  const events = new RecordingSecurityEvents();
  const rateLimits = options.rateLimits ?? RELAXED_RATE_LIMITS;
  const api = await composeApi({
    db,
    config,
    clock,
    ids: new ObjectIdGenerator(),
    logger,
    securityEvents: events,
    rateLimits,
    passwordHasher: options.passwordHasher ?? (await testHasher()),
    ...(options.projectQuota === undefined ? {} : { projectQuota: options.projectQuota }),
    ...(options.memberQuota === undefined ? {} : { memberQuota: options.memberQuota }),
    ...(options.taskQuota === undefined ? {} : { taskQuota: options.taskQuota }),
  });
  const app = createApp({
    config,
    logger,
    securityEvents: events,
    clock,
    health: healthy,
    rateLimits,
    ...api,
    modules: [...api.modules, ...(options.modules ?? [])],
  });
  return { app, api, clock, events, logs, config };
};

export interface TestUser {
  id: string;
  email: string;
  name: string;
  password: string;
}

let userSequence = 0;

/** Inserta un usuario de prueba (`example.com`, contraseña efímera). Solo en tests: el alta real es F4. */
export const insertUser = async (
  db: Db,
  overrides: Partial<{ email: string; name: string; password: string; disabledAt: Date; anonymizedAt: Date }> = {},
): Promise<TestUser> => {
  userSequence += 1;
  const user = {
    email: overrides.email ?? `user${userSequence}-${new ObjectId().toHexString()}@example.com`,
    name: overrides.name ?? `Usuario ${userSequence}`,
    password: overrides.password ?? `contrasena-de-prueba-${userSequence}`,
  };
  const now = new Date('2026-12-01T00:00:00.000Z');
  const anonymized = overrides.anonymizedAt !== undefined;
  const result = await db.collection('users').insertOne({
    email: user.email,
    name: user.name,
    passwordHash: anonymized ? null : await (await testHasher()).hash(user.password),
    disabledAt: overrides.disabledAt ?? null,
    anonymizedAt: overrides.anonymizedAt ?? null,
    createdAt: now,
    updatedAt: now,
  });
  return { id: result.insertedId.toHexString(), ...user };
};

/** Cookies de una respuesta por nombre, con sus atributos en minúsculas. */
export const setCookies = (response: Response): Map<string, { value: string; attributes: string[] }> => {
  const header = response.headers['set-cookie'] as unknown;
  const lines = Array.isArray(header) ? (header as string[]) : typeof header === 'string' ? [header] : [];
  const cookies = new Map<string, { value: string; attributes: string[] }>();
  for (const line of lines) {
    const [pair = '', ...attributes] = line.split(';').map((part) => part.trim());
    const index = pair.indexOf('=');
    cookies.set(pair.slice(0, index), {
      value: pair.slice(index + 1),
      attributes: attributes.map((attribute) => attribute.toLowerCase()),
    });
  }
  return cookies;
};

export const AUTH = {
  csrf: '/api/v1/auth/csrf',
  login: '/api/v1/auth/login',
  refresh: '/api/v1/auth/refresh',
  logout: '/api/v1/auth/logout',
  me: '/api/v1/auth/me',
} as const;

export type Agent = ReturnType<typeof request.agent>;

/** Token CSRF de `GET /auth/csrf` con el jar de cookies del agente. */
export const csrfToken = async (agent: Agent): Promise<string> => {
  const response = await agent.get(AUTH.csrf).expect(200);
  return (response.body as { csrfToken: string }).csrfToken;
};

/** Login con un token CSRF anónimo. Devuelve el token CSRF vinculado de la respuesta. */
export const login = async (agent: Agent, user: Pick<TestUser, 'email' | 'password'>): Promise<string> => {
  const token = await csrfToken(agent);
  const response = await agent
    .post(AUTH.login)
    .set('X-CSRF-Token', token)
    .send({ email: user.email, password: user.password })
    .expect(200);
  return (response.body as { csrfToken: string }).csrfToken;
};

export const ACCOUNT = {
  register: '/api/v1/auth/register',
  preview: '/api/v1/auth/register/preview',
  password: '/api/v1/auth/password',
  reset: '/api/v1/auth/password/reset',
  revokeAll: '/api/v1/auth/sessions/revoke-all',
} as const;

/** Casos de uso del CLI sobre la base de datos de test, con un reloj y eventos propios. */
export const testAdministration = (db: Db, clock: Clock = new MutableClock(), events = new RecordingSecurityEvents()) =>
  createAuthAdministration({ db, config: TEST_CONFIG, clock, securityEvents: events });

/** Token de un enlace `APP_URL/…#token=…`. */
export const tokenFromLink = (link: string): string => {
  const match = /#token=([A-Za-z0-9_-]{43})$/.exec(link);
  if (match?.[1] === undefined) {
    throw new Error('Enlace sin token');
  }
  return match[1];
};

let inviteSequence = 0;

/** Email nuevo de `example.com` para cada alta de test. */
export const newEmail = (prefix = 'alta'): string => {
  inviteSequence += 1;
  return `${prefix}${inviteSequence}-${new ObjectId().toHexString()}@example.com`;
};
