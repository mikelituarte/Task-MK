import type { Request, RequestHandler } from 'express';
import type { Db } from 'mongodb';

import { GetCurrentUser } from '#src/modules/auth/application/GetCurrentUser.js';
import { IssueCsrfToken } from '#src/modules/auth/application/IssueCsrfToken.js';
import { LoginUser } from '#src/modules/auth/application/LoginUser.js';
import { Logout } from '#src/modules/auth/application/Logout.js';
import { RefreshSession } from '#src/modules/auth/application/RefreshSession.js';
import { SessionIssuer, type SessionSettings } from '#src/modules/auth/application/SessionIssuer.js';
import type { PasswordHasher } from '#src/modules/auth/domain/ports.js';
import { AUTH_PATHS, createAuthRoutes } from '#src/modules/auth/infrastructure/http/authRoutes.js';
import { SessionCookies } from '#src/modules/auth/infrastructure/http/cookies.js';
import { SessionResolver } from '#src/modules/auth/infrastructure/http/SessionResolver.js';
import { MongoLoginThrottle } from '#src/modules/auth/infrastructure/persistence/MongoLoginThrottle.js';
import { MongoRefreshTokenRepository } from '#src/modules/auth/infrastructure/persistence/MongoRefreshTokenRepository.js';
import { MongoUserRepository } from '#src/modules/auth/infrastructure/persistence/MongoUserRepository.js';
import { Argon2PasswordHasher } from '#src/modules/auth/infrastructure/security/Argon2PasswordHasher.js';
import { CryptoOpaqueTokenGenerator } from '#src/modules/auth/infrastructure/security/CryptoOpaqueTokenGenerator.js';
import { HmacCsrfTokenService } from '#src/modules/auth/infrastructure/security/HmacCsrfTokenService.js';
import { JwtTokenService } from '#src/modules/auth/infrastructure/security/JwtTokenService.js';
import type { Clock } from '#src/shared/application/Clock.js';
import type { IdGenerator } from '#src/shared/application/IdGenerator.js';
import type { SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { AppConfig } from '#src/shared/infrastructure/config/config.js';
import { createCsrfGuard, type CsrfGuardOptions } from '#src/shared/infrastructure/http/middlewares/csrf.js';
import { createRateLimiter, type RateLimits } from '#src/shared/infrastructure/http/middlewares/rateLimit.js';
import { createSessionReader, requireSession } from '#src/shared/infrastructure/http/middlewares/session.js';
import type { RouteGuards, RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';
import type { Logger } from '#src/shared/infrastructure/logger/logger.js';

export { AUTH_PATHS } from '#src/modules/auth/infrastructure/http/authRoutes.js';

export type AuthConfig = Pick<
  AppConfig,
  | 'jwtAccessSecret'
  | 'jwtAccessTtlSeconds'
  | 'refreshTtlSeconds'
  | 'refreshFamilyTtlSeconds'
  | 'refreshGraceSeconds'
  | 'csrfSecret'
  | 'loginThrottleSecret'
  | 'cookieSecure'
  | 'appUrl'
>;

export interface AuthModuleDependencies {
  db: Db;
  config: AuthConfig;
  clock: Clock;
  ids: IdGenerator;
  logger: Logger;
  securityEvents: SecurityEventLogger;
  rateLimits: RateLimits;
  /** Por defecto, Argon2id. Los tests pueden envolverlo con un espía (REQ-A08). */
  passwordHasher?: PasswordHasher;
}

export interface AuthModule {
  routes: RouteModule;
  guards: RouteGuards;
  /** Lectura no bloqueante de la sesión desde la cookie del access token. */
  sessionReader: RequestHandler;
  /** Refresh con cookie: solo su límite propio, no el general (D-45). */
  generalRateLimitExempt: (req: Request) => boolean;
}

/** Composición del módulo `auth` (plan-backend §3.3, regla 6): inyección manual. */
export const createAuthModule = async (deps: AuthModuleDependencies): Promise<AuthModule> => {
  const { config, clock, securityEvents } = deps;
  const settings: SessionSettings = {
    accessTtlSeconds: config.jwtAccessTtlSeconds,
    refreshTtlSeconds: config.refreshTtlSeconds,
    familyTtlSeconds: config.refreshFamilyTtlSeconds,
    graceSeconds: config.refreshGraceSeconds,
  };

  const users = new MongoUserRepository(deps.db);
  const refreshTokens = new MongoRefreshTokenRepository(deps.db);
  const throttle = new MongoLoginThrottle(deps.db, config.loginThrottleSecret);
  const hasher = deps.passwordHasher ?? (await Argon2PasswordHasher.create());
  const tokens = new JwtTokenService(config.jwtAccessSecret, config.jwtAccessTtlSeconds, clock);
  const csrf = new HmacCsrfTokenService(config.csrfSecret, clock);
  const opaqueTokens = new CryptoOpaqueTokenGenerator();
  const cookies = new SessionCookies(config.cookieSecure);
  const resolver = new SessionResolver({ cookies, refreshTokens, opaqueTokens, tokens, clock });

  const sessions = new SessionIssuer({ refreshTokens, opaqueTokens, tokens, csrf, ids: deps.ids, clock, settings });
  const routes = createAuthRoutes(
    {
      issueCsrfToken: new IssueCsrfToken({ csrf, refreshTokens, clock }),
      login: new LoginUser({ users, hasher, throttle, sessions, events: securityEvents, clock }),
      refresh: new RefreshSession({
        users,
        refreshTokens,
        opaqueTokens,
        sessions,
        events: securityEvents,
        clock,
        settings,
      }),
      logout: new Logout({ refreshTokens, events: securityEvents, clock }),
      getCurrentUser: new GetCurrentUser(users),
    },
    cookies,
    resolver,
  );

  const csrfOptions: CsrfGuardOptions = {
    tokens: csrf,
    appOrigin: config.appUrl,
    readCookieToken: (req) => cookies.read(req, 'csrf'),
    securityEvents,
  };
  const limiterDeps = { logger: deps.logger, securityEvents };
  const refreshFamily = async (req: Request): Promise<string | null> => (await resolver.refresh(req))?.familyId ?? null;

  const guards: RouteGuards = {
    authenticate: requireSession,
    csrf: {
      session: createCsrfGuard(
        { resolve: (req) => req.session?.sessionId ?? null, whenMissing: 'unauthenticated' },
        csrfOptions,
      ),
      anonymous: createCsrfGuard({ resolve: (req) => resolver.csrfFamily(req), whenMissing: 'anonymous' }, csrfOptions),
      family: createCsrfGuard(
        {
          resolve: refreshFamily,
          whenMissing: 'unauthenticated',
          // Refresh rechazado con 401: limpia access y refresh (§8.4).
          onUnauthenticated: (res) => cookies.clear(res, 'access', 'refresh'),
        },
        csrfOptions,
      ),
      conditional: createCsrfGuard(
        { resolve: async (req) => (await resolver.logout(req))?.familyId ?? null, whenMissing: 'skip' },
        csrfOptions,
      ),
    },
    limiters: {
      // Una sola instancia: contador compartido por todas las rutas de 10/min (§8.5).
      'auth-strict': createRateLimiter({ name: 'auth-strict', rule: deps.rateLimits['auth-strict'] }, limiterDeps),
      refresh: [
        createRateLimiter(
          {
            name: 'refresh',
            rule: deps.rateLimits.refresh,
            keyGenerator: async (req) => `family:${(await refreshFamily(req)) ?? ''}`,
            skip: async (req) => (await refreshFamily(req)) === null,
          },
          limiterDeps,
        ),
        // Sin cookie resoluble se aplica el límite sin sesión, por IP (D-45).
        createRateLimiter(
          {
            name: 'refresh-anonymous',
            rule: deps.rateLimits.anonymous,
            skip: async (req) => (await refreshFamily(req)) !== null,
          },
          limiterDeps,
        ),
      ],
    },
  };

  return {
    routes,
    guards,
    sessionReader: createSessionReader({ verifier: tokens, readAccessToken: (req) => cookies.read(req, 'access') }),
    generalRateLimitExempt: (req) =>
      req.method === 'POST' && req.path === AUTH_PATHS.refresh && cookies.read(req, 'refresh') !== undefined,
  };
};
