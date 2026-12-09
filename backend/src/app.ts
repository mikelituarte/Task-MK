import cookieParser from 'cookie-parser';
import express, { type Express, type Request, type RequestHandler } from 'express';

import type { Clock } from '#src/shared/application/Clock.js';
import type { SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { AppConfig } from '#src/shared/infrastructure/config/config.js';
import type { HealthCheck } from '#src/shared/infrastructure/database/database.js';
import { errorHandler } from '#src/shared/infrastructure/http/middlewares/errorHandler.js';
import { createHttpLogger } from '#src/shared/infrastructure/http/middlewares/httpLogger.js';
import { notFound } from '#src/shared/infrastructure/http/middlewares/notFound.js';
import { createGeneralRateLimit, type RateLimits } from '#src/shared/infrastructure/http/middlewares/rateLimit.js';
import { requestId } from '#src/shared/infrastructure/http/middlewares/requestId.js';
import { noStore, securityHeaders } from '#src/shared/infrastructure/http/middlewares/securityHeaders.js';
import { createHealthModule } from '#src/shared/infrastructure/http/routes/healthRoutes.js';
import { buildRouter, type RouteGuards, type RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';
import type { Logger } from '#src/shared/infrastructure/logger/logger.js';

export interface AppDependencies {
  config: Pick<AppConfig, 'trustProxy' | 'appUrl' | 'cookieSecure'>;
  logger: Logger;
  securityEvents: SecurityEventLogger;
  clock: Clock;
  health: HealthCheck;
  rateLimits: RateLimits;
  /** Módulos de la API (auth, projects, tasks…), compuestos en su `index.ts`. */
  modules: readonly RouteModule[];
  guards: RouteGuards;
  /** Lectura no bloqueante de la sesión desde el access token (la aporta `auth`). */
  sessionReader?: RequestHandler;
  /** Peticiones que no cuentan para el límite general porque tienen el suyo (refresh, D-45). */
  generalRateLimitExempt?: (req: Request) => boolean;
}

/** Todos los módulos de rutas, incluidos los health checks. */
export const routeModules = (deps: Pick<AppDependencies, 'health' | 'modules'>): RouteModule[] => [
  createHealthModule(deps.health),
  ...deps.modules,
];

/**
 * Crea la aplicación Express (plan-backend §3.7). Nunca se monta `cors`: la SPA y la API
 * comparten origen en todos los entornos (SEC-011).
 */
export const createApp = (deps: AppDependencies): Express => {
  const app = express();
  app.disable('x-powered-by');
  // Número de saltos de proxy de confianza; nunca `true` (SEC-022).
  app.set('trust proxy', deps.config.trustProxy);
  // Analizador simple: `?a[$ne]=x` queda como clave literal y Zod `.strict()` la rechaza.
  app.set('query parser', 'simple');

  const modules = routeModules(deps);
  const httpDeps = { logger: deps.logger, securityEvents: deps.securityEvents };

  app.use(requestId);
  app.use(createHttpLogger(deps.logger));
  app.use(securityHeaders());
  app.use(noStore);
  app.use(cookieParser());
  // Health checks, antes de cualquier límite de tasa (D-45).
  app.use(buildRouter(modules, deps.guards, (route) => route.rateLimit === 'none'));
  // Lectura no bloqueante de la sesión, antes del límite general (por usuario con sesión).
  if (deps.sessionReader !== undefined) {
    app.use(deps.sessionReader);
  }
  app.use(createGeneralRateLimit(deps.rateLimits, httpDeps, deps.generalRateLimitExempt));
  app.use(buildRouter(modules, deps.guards, (route) => route.rateLimit !== 'none'));
  app.use(notFound);
  app.use(errorHandler);
  return app;
};
