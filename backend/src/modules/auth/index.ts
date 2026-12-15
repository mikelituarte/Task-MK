import type { Request, RequestHandler } from 'express';
import type { Db } from 'mongodb';

import {
  DisableUser,
  EnableUser,
  IssueInviteLink,
  IssuePasswordResetLink,
  type AccountAdministrationDependencies,
} from '#src/modules/auth/application/AccountAdministration.js';
import { ChangePassword } from '#src/modules/auth/application/ChangePassword.js';
import { GetCurrentUser } from '#src/modules/auth/application/GetCurrentUser.js';
import { IssueCsrfToken } from '#src/modules/auth/application/IssueCsrfToken.js';
import { LoginUser } from '#src/modules/auth/application/LoginUser.js';
import { Logout } from '#src/modules/auth/application/Logout.js';
import { PreviewInvite } from '#src/modules/auth/application/PreviewInvite.js';
import { RefreshSession } from '#src/modules/auth/application/RefreshSession.js';
import { RegisterUser } from '#src/modules/auth/application/RegisterUser.js';
import { ResetPassword } from '#src/modules/auth/application/ResetPassword.js';
import { RevokeAllSessions } from '#src/modules/auth/application/RevokeAllSessions.js';
import { SessionIssuer, type SessionSettings } from '#src/modules/auth/application/SessionIssuer.js';
import { PasswordPolicy } from '#src/modules/auth/domain/PasswordPolicy.js';
import { normalizeEmail } from '#src/modules/auth/domain/User.js';
import type { PasswordHasher } from '#src/modules/auth/domain/ports.js';
import { AUTH_PATHS, createAuthRoutes } from '#src/modules/auth/infrastructure/http/authRoutes.js';
import { SessionCookies } from '#src/modules/auth/infrastructure/http/cookies.js';
import { SessionResolver } from '#src/modules/auth/infrastructure/http/SessionResolver.js';
import { MongoAccountTokenRepository } from '#src/modules/auth/infrastructure/persistence/MongoAccountTokenRepository.js';
import { MongoLoginThrottle } from '#src/modules/auth/infrastructure/persistence/MongoLoginThrottle.js';
import { MongoRefreshTokenRepository } from '#src/modules/auth/infrastructure/persistence/MongoRefreshTokenRepository.js';
import { MongoUserRepository } from '#src/modules/auth/infrastructure/persistence/MongoUserRepository.js';
import { Argon2PasswordHasher } from '#src/modules/auth/infrastructure/security/Argon2PasswordHasher.js';
import { CryptoOpaqueTokenGenerator } from '#src/modules/auth/infrastructure/security/CryptoOpaqueTokenGenerator.js';
import { FileCommonPasswordList } from '#src/modules/auth/infrastructure/security/FileCommonPasswordList.js';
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
  const accountTokens = new MongoAccountTokenRepository(deps.db);
  const policy = new PasswordPolicy(new FileCommonPasswordList());
  const events = securityEvents;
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
      register: new RegisterUser({ users, accountTokens, opaqueTokens, policy, hasher, sessions, events, clock }),
      previewInvite: new PreviewInvite({ accountTokens, opaqueTokens, clock }),
      changePassword: new ChangePassword({ users, refreshTokens, policy, hasher, events, clock }),
      resetPassword: new ResetPassword({
        users,
        accountTokens,
        opaqueTokens,
        refreshTokens,
        policy,
        hasher,
        events,
        clock,
      }),
      revokeAllSessions: new RevokeAllSessions({ refreshTokens, events, clock }),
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

export interface AuthAdministrationDependencies {
  db: Db;
  config: Pick<AppConfig, 'appUrl'>;
  clock: Clock;
  securityEvents: SecurityEventLogger;
}

export interface AuthAdministration {
  issueInviteLink: IssueInviteLink;
  issuePasswordResetLink: IssuePasswordResetLink;
  disableUser: DisableUser;
  enableUser: EnableUser;
}

/** Casos de uso de los comandos de administración (§8.12), para el CLI. Sin HTTP ni Argon2. */
export const createAuthAdministration = (deps: AuthAdministrationDependencies): AuthAdministration => {
  const shared: AccountAdministrationDependencies = {
    users: new MongoUserRepository(deps.db),
    accountTokens: new MongoAccountTokenRepository(deps.db),
    refreshTokens: new MongoRefreshTokenRepository(deps.db),
    opaqueTokens: new CryptoOpaqueTokenGenerator(),
    events: deps.securityEvents,
    clock: deps.clock,
    appUrl: deps.config.appUrl,
  };
  return {
    issueInviteLink: new IssueInviteLink(shared),
    issuePasswordResetLink: new IssuePasswordResetLink(shared),
    disableUser: new DisableUser(shared),
    enableUser: new EnableUser(shared),
  };
};

/** Usuario resuelto por lote para otros módulos: solo `id`, `name` y `email`. */
export interface UserSummary {
  id: string;
  name: string;
  email: string;
}

export interface UserLookup {
  findByIds(ids: readonly string[]): Promise<UserSummary[]>;
  /** Solo el ID de la cuenta con ese email (normalizado aquí), o `null`. */
  findIdByEmail(email: string): Promise<string | null>;
}

/**
 * Búsqueda por lote sobre el repositorio de `auth`. `app.ts`/`main.ts` la cablean como el puerto
 * `UserDirectory` de `projects` (§3.3, regla 5; §3.5), sin que un módulo importe el interior del
 * otro. Nunca expone `passwordHash` ni campos de estado.
 */
export const createUserLookup = (db: Db): UserLookup => {
  const users = new MongoUserRepository(db);
  return {
    findByIds: async (ids) =>
      (await users.findManyByIds(ids)).map((user) => ({ id: user.id, name: user.name, email: user.email })),
    findIdByEmail: async (email) => (await users.findByEmail(normalizeEmail(email)))?.id ?? null,
  };
};
