import type { Request } from 'express';

import type { GetCurrentUser } from '#src/modules/auth/application/GetCurrentUser.js';
import type { IssueCsrfToken } from '#src/modules/auth/application/IssueCsrfToken.js';
import type { LoginUser } from '#src/modules/auth/application/LoginUser.js';
import type { Logout } from '#src/modules/auth/application/Logout.js';
import type { RefreshSession } from '#src/modules/auth/application/RefreshSession.js';
import { UnauthenticatedError } from '#src/modules/auth/domain/errors.js';
import type { AuditContext } from '#src/shared/application/SecurityEventLogger.js';
import type { RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';

import type { SessionCookies } from '#src/modules/auth/infrastructure/http/cookies.js';
import { emptyQuerySchema, loginBodySchema, type LoginBody } from '#src/modules/auth/infrastructure/http/schemas.js';
import type { SessionResolver } from '#src/modules/auth/infrastructure/http/SessionResolver.js';

export const AUTH_PATHS = {
  csrf: '/api/v1/auth/csrf',
  login: '/api/v1/auth/login',
  refresh: '/api/v1/auth/refresh',
  logout: '/api/v1/auth/logout',
  me: '/api/v1/auth/me',
} as const;

export interface AuthUseCases {
  issueCsrfToken: IssueCsrfToken;
  login: LoginUser;
  refresh: RefreshSession;
  logout: Logout;
  getCurrentUser: GetCurrentUser;
}

/** IP real (`req.ip`, según `TRUST_PROXY`) y `requestId` para los eventos de seguridad. */
const auditOf = (req: Request): AuditContext => ({ ip: req.ip ?? null, requestId: req.requestId });

/**
 * Rutas de `auth` de F3 (plan-backend §8.1). Controllers finos: validan (en el manifiesto),
 * llaman al caso de uso y fijan cookies y DTO.
 */
export const createAuthRoutes = (
  useCases: AuthUseCases,
  cookies: SessionCookies,
  resolver: SessionResolver,
): RouteModule => ({
  name: 'auth',
  routes: [
    {
      method: 'get',
      path: AUTH_PATHS.csrf,
      auth: 'none',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 200, user: 200 },
      schemas: { query: emptyQuerySchema },
      handler: async (req, res) => {
        const result = await useCases.issueCsrfToken.execute({
          familyId: await resolver.csrfFamily(req),
          currentToken: cookies.read(req, 'csrf'),
        });
        if (result.cookieMaxAgeSeconds !== null) {
          cookies.set(res, 'csrf', { value: result.token, maxAgeSeconds: result.cookieMaxAgeSeconds });
        }
        res.status(200).json({ csrfToken: result.token });
      },
    },
    {
      method: 'post',
      path: AUTH_PATHS.login,
      auth: 'none',
      csrf: 'anonymous',
      rateLimit: 'auth-strict',
      matrix: { anonymous: 200, user: 200 },
      jsonBody: true,
      schemas: { query: emptyQuerySchema, body: loginBodySchema },
      handler: async (req, res) => {
        const body = req.validated.body as LoginBody;
        const { user, session } = await useCases.login.execute({
          email: body.email,
          password: body.password,
          audit: auditOf(req),
        });
        cookies.setSession(res, session);
        cookies.set(res, 'csrf', session.csrf);
        res
          .status(200)
          .json({ user: { id: user.id, email: user.email, name: user.name }, csrfToken: session.csrf.value });
      },
    },
    {
      method: 'post',
      path: AUTH_PATHS.refresh,
      auth: 'none',
      csrf: 'family',
      rateLimit: 'refresh',
      matrix: { anonymous: 401, user: 204 },
      schemas: { query: emptyQuerySchema },
      handler: async (req, res) => {
        const refreshToken = cookies.read(req, 'refresh');
        try {
          if (refreshToken === undefined) {
            throw new UnauthenticatedError();
          }
          const session = await useCases.refresh.execute({ refreshToken, audit: auditOf(req) });
          cookies.setSession(res, session);
        } catch (error) {
          if (error instanceof UnauthenticatedError) {
            cookies.clear(res, 'access', 'refresh');
          }
          throw error;
        }
        res.status(204).end();
      },
    },
    {
      method: 'post',
      path: AUTH_PATHS.logout,
      auth: 'none',
      csrf: 'conditional',
      rateLimit: 'general',
      matrix: { anonymous: 204, user: 204 },
      schemas: { query: emptyQuerySchema },
      handler: async (req, res) => {
        await useCases.logout.execute({ session: await resolver.logout(req), audit: auditOf(req) });
        cookies.clear(res, 'access', 'refresh', 'csrf');
        res.status(204).end();
      },
    },
    {
      method: 'get',
      path: AUTH_PATHS.me,
      auth: 'session',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 401, user: 200 },
      schemas: { query: emptyQuerySchema },
      handler: async (req, res) => {
        if (req.session === undefined) {
          throw new UnauthenticatedError();
        }
        const user = await useCases.getCurrentUser.execute({ userId: req.session.userId });
        res.status(200).json({ id: user.id, email: user.email, name: user.name });
      },
    },
  ],
});
