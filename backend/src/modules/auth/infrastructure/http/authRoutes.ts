import type { Request } from 'express';

import type { GetCurrentUser } from '#src/modules/auth/application/GetCurrentUser.js';
import type { IssueCsrfToken } from '#src/modules/auth/application/IssueCsrfToken.js';
import type { LoginUser } from '#src/modules/auth/application/LoginUser.js';
import type { Logout } from '#src/modules/auth/application/Logout.js';
import type { ChangePassword } from '#src/modules/auth/application/ChangePassword.js';
import type { PreviewInvite } from '#src/modules/auth/application/PreviewInvite.js';
import type { RefreshSession } from '#src/modules/auth/application/RefreshSession.js';
import type { RegisterUser } from '#src/modules/auth/application/RegisterUser.js';
import type { ResetPassword } from '#src/modules/auth/application/ResetPassword.js';
import type { RevokeAllSessions } from '#src/modules/auth/application/RevokeAllSessions.js';
import { PasswordPolicyError, UnauthenticatedError } from '#src/modules/auth/domain/errors.js';
import type { AuditContext } from '#src/shared/application/SecurityEventLogger.js';
import { HttpError } from '#src/shared/infrastructure/http/errors/HttpError.js';
import type { RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';

import type { SessionCookies } from '#src/modules/auth/infrastructure/http/cookies.js';
import {
  changePasswordBodySchema,
  emptyQuerySchema,
  loginBodySchema,
  previewBodySchema,
  registerBodySchema,
  resetPasswordBodySchema,
  type ChangePasswordBody,
  type LoginBody,
  type PreviewBody,
  type RegisterBody,
  type ResetPasswordBody,
} from '#src/modules/auth/infrastructure/http/schemas.js';
import type { SessionResolver } from '#src/modules/auth/infrastructure/http/SessionResolver.js';

export const AUTH_PATHS = {
  csrf: '/api/v1/auth/csrf',
  login: '/api/v1/auth/login',
  refresh: '/api/v1/auth/refresh',
  logout: '/api/v1/auth/logout',
  me: '/api/v1/auth/me',
  register: '/api/v1/auth/register',
  registerPreview: '/api/v1/auth/register/preview',
  password: '/api/v1/auth/password',
  passwordReset: '/api/v1/auth/password/reset',
  revokeAll: '/api/v1/auth/sessions/revoke-all',
} as const;

export interface AuthUseCases {
  issueCsrfToken: IssueCsrfToken;
  login: LoginUser;
  refresh: RefreshSession;
  logout: Logout;
  getCurrentUser: GetCurrentUser;
  register: RegisterUser;
  previewInvite: PreviewInvite;
  changePassword: ChangePassword;
  resetPassword: ResetPassword;
  revokeAllSessions: RevokeAllSessions;
}

/** IP real (`req.ip`, según `TRUST_PROXY`) y `requestId` para los eventos de seguridad. */
const auditOf = (req: Request): AuditContext => ({ ip: req.ip ?? null, requestId: req.requestId });

/**
 * Un fallo de la política de contraseñas es un 400 `VALIDATION_ERROR` sobre el campo de la
 * contraseña de cada ruta (D-05), con el mismo formato que los errores de Zod.
 */
const withPasswordField = async <T>(field: string, operation: () => Promise<T>): Promise<T> => {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof PasswordPolicyError) {
      throw new HttpError('VALIDATION_ERROR', 'La petición no es válida', [{ field, message: error.message }]);
    }
    throw error;
  }
};

/**
 * Rutas de `auth` (plan-backend §8.1; `DELETE /auth/me` llega en F8). Controllers finos: validan (en el manifiesto),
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
    {
      method: 'post',
      path: AUTH_PATHS.register,
      auth: 'none',
      csrf: 'anonymous',
      rateLimit: 'auth-strict',
      matrix: { anonymous: 201, user: 201 },
      jsonBody: true,
      schemas: { query: emptyQuerySchema, body: registerBodySchema },
      handler: async (req, res) => {
        const body = req.validated.body as RegisterBody;
        const { user, session } = await withPasswordField('password', () =>
          useCases.register.execute({ ...body, audit: auditOf(req) }),
        );
        cookies.setSession(res, session);
        cookies.set(res, 'csrf', session.csrf);
        res
          .status(201)
          .json({ user: { id: user.id, email: user.email, name: user.name }, csrfToken: session.csrf.value });
      },
    },
    {
      method: 'post',
      path: AUTH_PATHS.registerPreview,
      auth: 'none',
      csrf: 'anonymous',
      rateLimit: 'auth-strict',
      matrix: { anonymous: 200, user: 200 },
      jsonBody: true,
      schemas: { query: emptyQuerySchema, body: previewBodySchema },
      handler: async (req, res) => {
        const body = req.validated.body as PreviewBody;
        const { email } = await useCases.previewInvite.execute({ token: body.token });
        res.status(200).json({ email });
      },
    },
    {
      method: 'post',
      path: AUTH_PATHS.password,
      auth: 'session',
      csrf: 'session',
      rateLimit: 'auth-strict',
      matrix: { anonymous: 401, user: 204 },
      jsonBody: true,
      schemas: { query: emptyQuerySchema, body: changePasswordBodySchema },
      handler: async (req, res) => {
        if (req.session === undefined) {
          throw new UnauthenticatedError();
        }
        const { userId, sessionId } = req.session;
        const body = req.validated.body as ChangePasswordBody;
        await withPasswordField('newPassword', () =>
          useCases.changePassword.execute({ ...body, userId, sessionId, audit: auditOf(req) }),
        );
        res.status(204).end();
      },
    },
    {
      method: 'post',
      path: AUTH_PATHS.passwordReset,
      auth: 'none',
      csrf: 'anonymous',
      rateLimit: 'auth-strict',
      matrix: { anonymous: 204, user: 204 },
      jsonBody: true,
      schemas: { query: emptyQuerySchema, body: resetPasswordBodySchema },
      handler: async (req, res) => {
        const body = req.validated.body as ResetPasswordBody;
        await withPasswordField('password', () => useCases.resetPassword.execute({ ...body, audit: auditOf(req) }));
        res.status(204).end();
      },
    },
    {
      method: 'post',
      path: AUTH_PATHS.revokeAll,
      auth: 'session',
      csrf: 'session',
      rateLimit: 'general',
      matrix: { anonymous: 401, user: 204 },
      schemas: { query: emptyQuerySchema },
      handler: async (req, res) => {
        if (req.session === undefined) {
          throw new UnauthenticatedError();
        }
        await useCases.revokeAllSessions.execute({ userId: req.session.userId, audit: auditOf(req) });
        // Incluye la sesión actual (D-30): el frontend se comporta como en logout.
        cookies.clear(res, 'access', 'refresh', 'csrf');
        res.status(204).end();
      },
    },
  ],
});
