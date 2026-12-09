import type { Request, RequestHandler } from 'express';
import { rateLimit, type Options } from 'express-rate-limit';

import type { SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import { HttpError } from '#src/shared/infrastructure/http/errors/HttpError.js';
import type { Logger } from '#src/shared/infrastructure/logger/logger.js';

/**
 * Límites de tasa (plan-backend §8.5). Contadores en memoria: se reinician en cada
 * despliegue y valen para una única réplica (riesgo aceptado).
 */

export interface RateLimitRule {
  windowMs: number;
  limit: number;
}

/** Límites específicos que una ruta puede declarar en el manifiesto. */
export type SpecificRateLimit = 'auth-strict' | 'refresh' | 'invitations';

export interface RateLimits {
  /** Peticiones sin sesión, por IP. */
  anonymous: RateLimitRule;
  /** Peticiones con sesión, por usuario. */
  authenticated: RateLimitRule;
  /** Mutaciones con sesión, por usuario (incluidas en `authenticated`). */
  authenticatedMutations: RateLimitRule;
  /** login, register, password, password/reset, DELETE /auth/me, register/preview: contador compartido por IP. */
  'auth-strict': RateLimitRule;
  /** /auth/refresh, por familia. */
  refresh: RateLimitRule;
  /** POST /projects/:projectId/invitations, por usuario. */
  invitations: RateLimitRule;
}

const MINUTE = 60_000;

export const DEFAULT_RATE_LIMITS: RateLimits = {
  anonymous: { windowMs: MINUTE, limit: 60 },
  authenticated: { windowMs: MINUTE, limit: 300 },
  authenticatedMutations: { windowMs: MINUTE, limit: 60 },
  'auth-strict': { windowMs: MINUTE, limit: 10 },
  refresh: { windowMs: MINUTE, limit: 30 },
  invitations: { windowMs: 60 * MINUTE, limit: 20 },
};

export interface RateLimiterDependencies {
  logger: Logger;
  securityEvents: SecurityEventLogger;
}

export interface RateLimiterOptions {
  /** Nombre del límite: aparece en el evento `abuse.rate_limited`. */
  name: string;
  rule: RateLimitRule;
  /** Por defecto, la IP de `req.ip` (con `trust proxy`), agrupando IPv6 por /56. */
  keyGenerator?: (req: Request) => string | Promise<string>;
  skip?: (req: Request) => boolean | Promise<boolean>;
}

/**
 * Crea un limitador que responde 429 `RATE_LIMITED` con `Retry-After` y registra
 * `abuse.rate_limited`. Cada llamada crea un contador nuevo: para compartirlo entre
 * rutas, se reutiliza la misma instancia.
 */
export const createRateLimiter = (options: RateLimiterOptions, deps: RateLimiterDependencies): RequestHandler => {
  const config: Partial<Options> = {
    windowMs: options.rule.windowMs,
    limit: options.rule.limit,
    identifier: options.name,
    // `standardHeaders` es necesario para que la librería fije `Retry-After` en el 429.
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    logger: {
      error: (error: unknown, message?: string) => deps.logger.error({ err: error }, message ?? 'express-rate-limit'),
      warn: (error: unknown, message?: string) => deps.logger.warn({ err: error }, message ?? 'express-rate-limit'),
    },
    handler: (req, _res, next) => {
      deps.securityEvents.log({
        event: 'abuse.rate_limited',
        userId: req.actor?.userId ?? null,
        ip: req.ip ?? null,
        requestId: req.requestId,
        result: 'failure',
        details: { limiter: options.name },
      });
      next(new HttpError('RATE_LIMITED', 'Demasiadas peticiones; inténtalo más tarde'));
    },
  };
  if (options.keyGenerator === undefined) {
    // Clave por IP: agrupa IPv6 por /56 para que una subred no esquive el límite.
    config.ipv6Subnet = 56;
  } else {
    config.keyGenerator = options.keyGenerator;
  }
  if (options.skip !== undefined) {
    config.skip = options.skip;
  }
  return rateLimit(config);
};

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Límite general, montado después de los health checks (D-45) y de la lectura de sesión:
 * por IP sin sesión; por usuario con sesión, con un tope aparte para mutaciones.
 */
export const createGeneralRateLimit = (
  limits: RateLimits,
  deps: RateLimiterDependencies,
  /** Peticiones con su propio límite en lugar del general (refresh con cookie, D-45). */
  exempt: (req: Request) => boolean = () => false,
): RequestHandler[] => {
  const userKey = (req: Request): string => `user:${req.actor?.userId ?? ''}`;
  return [
    createRateLimiter(
      { name: 'anonymous', rule: limits.anonymous, skip: (req) => req.actor !== undefined || exempt(req) },
      deps,
    ),
    createRateLimiter(
      {
        name: 'authenticated',
        rule: limits.authenticated,
        keyGenerator: userKey,
        skip: (req) => req.actor === undefined || exempt(req),
      },
      deps,
    ),
    createRateLimiter(
      {
        name: 'authenticated-mutations',
        rule: limits.authenticatedMutations,
        keyGenerator: userKey,
        skip: (req) => req.actor === undefined || SAFE_METHODS.has(req.method) || exempt(req),
      },
      deps,
    ),
  ];
};
