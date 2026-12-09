import type { Request, RequestHandler } from 'express';

import type { AccessTokenVerifier } from '#src/shared/application/SessionTokens.js';
import { HttpError } from '#src/shared/infrastructure/http/errors/HttpError.js';

export interface SessionReaderOptions {
  verifier: AccessTokenVerifier;
  /** Lee el access token de la cookie de la petición. */
  readAccessToken: (req: Request) => string | undefined;
}

/**
 * Lectura no bloqueante de la sesión (plan-backend §3.7): con un access token válido fija
 * `req.session` y `req.actor`; sin él, o si no es válido, sigue sin sesión. El 401 lo da
 * `requireSession` en las rutas protegidas.
 */
export const createSessionReader =
  (options: SessionReaderOptions): RequestHandler =>
  async (req, _res, next) => {
    const token = options.readAccessToken(req);
    if (token !== undefined && token !== '') {
      const session = await options.verifier.verify(token);
      if (session !== null) {
        req.session = session;
        req.actor = { userId: session.userId };
      }
    }
    next();
  };

/** Guard de autenticación: 401 `UNAUTHENTICATED` sin un access token válido. */
export const requireSession: RequestHandler = (req, _res, next) => {
  if (req.session === undefined) {
    next(new HttpError('UNAUTHENTICATED', 'Necesitas iniciar sesión'));
    return;
  }
  next();
};
