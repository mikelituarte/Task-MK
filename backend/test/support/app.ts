import type { Express } from 'express';

import { createApp, type AppDependencies } from '#src/app.js';
import type { Clock } from '#src/shared/application/Clock.js';
import type { SecurityEvent, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { HealthCheck } from '#src/shared/infrastructure/database/database.js';
import { DEFAULT_RATE_LIMITS, type RateLimits } from '#src/shared/infrastructure/http/middlewares/rateLimit.js';
import { createLogger, type Logger } from '#src/shared/infrastructure/logger/logger.js';
import { PinoSecurityEventLogger } from '#src/shared/infrastructure/logger/PinoSecurityEventLogger.js';

/** Secretos fijos de test: no contienen el marcador de ejemplo y no se usan fuera de los tests. */
export const TEST_ENV: Readonly<Record<string, string>> = {
  NODE_ENV: 'test',
  PORT: '3000',
  MONGODB_URI: 'mongodb://app:test-password@127.0.0.1:27017/taskmk',
  JWT_ACCESS_SECRET: 'test-jwt-access-secret-0123456789abcdef',
  JWT_ACCESS_TTL: '15m',
  REFRESH_TTL: '7d',
  REFRESH_FAMILY_TTL: '30d',
  REFRESH_GRACE_SECONDS: '30',
  CSRF_SECRET: 'test-csrf-secret-0123456789abcdef-0000',
  LOGIN_THROTTLE_SECRET: 'test-login-throttle-secret-0123456789ab',
  COOKIE_SECURE: 'false',
  APP_URL: 'http://localhost:5173',
  LOG_LEVEL: 'info',
  TRUST_PROXY: '1',
};

/** Límites altos para los tests funcionales (plan-backend §7). */
export const RELAXED_RATE_LIMITS: RateLimits = Object.fromEntries(
  Object.entries(DEFAULT_RATE_LIMITS).map(([name, rule]) => [name, { ...rule, limit: 10_000 }]),
) as unknown as RateLimits;

/** Salida del logger capturada en memoria, una entrada por línea JSON. */
export class LogCapture {
  readonly lines: string[] = [];

  write(chunk: string): void {
    this.lines.push(...chunk.split('\n').filter((line) => line !== ''));
  }

  get text(): string {
    return this.lines.join('\n');
  }

  entries(): Record<string, unknown>[] {
    return this.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}

export class RecordingSecurityEvents implements SecurityEventLogger {
  readonly events: SecurityEvent[] = [];

  log(event: SecurityEvent): void {
    this.events.push(event);
  }
}

export const fixedClock = (iso = '2026-12-06T10:00:00.000Z'): Clock => ({ now: () => new Date(iso) });

export const healthy: HealthCheck = { ping: () => Promise.resolve(true) };

export interface TestApp {
  app: Express;
  logs: LogCapture;
  logger: Logger;
  securityEvents: SecurityEventLogger;
}

export const createTestApp = (overrides: Partial<AppDependencies> = {}): TestApp => {
  const logs = new LogCapture();
  const logger = createLogger({ level: 'info', nodeEnv: 'test' }, logs);
  const securityEvents = overrides.securityEvents ?? new PinoSecurityEventLogger(logger);
  const app = createApp({
    config: { trustProxy: 1, appUrl: 'http://localhost:5173', cookieSecure: false },
    logger,
    securityEvents,
    clock: fixedClock(),
    health: healthy,
    rateLimits: RELAXED_RATE_LIMITS,
    modules: [],
    guards: {},
    ...overrides,
  });
  return { app, logs, logger, securityEvents };
};
