import { timingSafeEqual } from 'node:crypto';

import type { Request, RequestHandler, Response } from 'express';

import type { SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import { ANONYMOUS_CSRF_BINDING, type CsrfTokenService } from '#src/shared/application/SessionTokens.js';
import { HttpError } from '#src/shared/infrastructure/http/errors/HttpError.js';

/**
 * Protección CSRF (plan-backend F3, tareas 4 a 6; §8.4 y §8.6). Factoría sin dependencias de
 * módulos: el vínculo esperado y el servicio de tokens llegan por parámetro (§3.3, regla 9).
 *
 * Orden de comprobaciones:
 * 1. Vínculo esperado (`sid`, familia o `anon`), resuelto según el modo de la ruta.
 * 2. `Sec-Fetch-Site` distinto de `same-origin` o `none`, u `Origin` distinto de `APP_URL`
 *    → 403 (D-20). Si faltan, se continúa.
 * 3. Cabecera `X-CSRF-Token` igual a la cookie, con comparación en tiempo constante.
 * 4. Firma válida para el vínculo esperado y sin caducar.
 */

export const CSRF_HEADER = 'X-CSRF-Token';

/** Qué hacer si no hay ninguna sesión resoluble. */
export type CsrfMissingSession =
  /** Se espera un token `anon` (login, register, password/reset, register/preview). */
  | 'anonymous'
  /** Sin sesión no se comprueba CSRF (logout). */
  | 'skip'
  /** 401 antes de comprobar CSRF (refresh sin cookie válida; rutas con sesión). */
  | 'unauthenticated';

export interface CsrfMode {
  /** Vínculo esperado, o `null` si no hay sesión resoluble. */
  resolve: (req: Request) => Promise<string | null> | string | null;
  whenMissing: CsrfMissingSession;
  /** Con `unauthenticated`: se llama antes de responder 401 (por ejemplo, para limpiar cookies). */
  onUnauthenticated?: (res: Response) => void;
}

export interface CsrfGuardOptions {
  tokens: CsrfTokenService;
  /** Origen de `APP_URL`, sin barra final. */
  appOrigin: string;
  readCookieToken: (req: Request) => string | undefined;
  securityEvents: SecurityEventLogger;
}

/** `Sec-Fetch-Site` que no indican otro origen (D-20). */
const SAME_ORIGIN_FETCH_SITES = new Set(['same-origin', 'none']);

/** Comparación en tiempo constante, comprobando antes la longitud. */
export const constantTimeEqual = (a: string, b: string): boolean => {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
};

type Rejection = 'cross_site' | 'origin' | 'missing_header' | 'missing_cookie' | 'mismatch' | 'invalid';

const rejectionFor = (req: Request, binding: string, options: CsrfGuardOptions): Rejection | null => {
  const fetchSite = req.get('Sec-Fetch-Site');
  if (fetchSite !== undefined && !SAME_ORIGIN_FETCH_SITES.has(fetchSite.toLowerCase())) {
    return 'cross_site';
  }
  const origin = req.get('Origin');
  if (origin !== undefined && origin !== options.appOrigin) {
    return 'origin';
  }
  const header = req.get(CSRF_HEADER);
  if (header === undefined || header === '') {
    return 'missing_header';
  }
  const cookie = options.readCookieToken(req);
  if (cookie === undefined || cookie === '') {
    return 'missing_cookie';
  }
  if (!constantTimeEqual(header, cookie)) {
    return 'mismatch';
  }
  return options.tokens.verify(header, binding) ? null : 'invalid';
};

export const createCsrfGuard =
  (mode: CsrfMode, options: CsrfGuardOptions): RequestHandler =>
  async (req, res, next) => {
    const resolved = await mode.resolve(req);
    if (resolved === null && mode.whenMissing === 'skip') {
      next();
      return;
    }
    if (resolved === null && mode.whenMissing === 'unauthenticated') {
      mode.onUnauthenticated?.(res);
      next(new HttpError('UNAUTHENTICATED', 'Necesitas iniciar sesión'));
      return;
    }
    const binding = resolved ?? ANONYMOUS_CSRF_BINDING;
    const rejection = rejectionFor(req, binding, options);
    if (rejection !== null) {
      options.securityEvents.log({
        event: 'abuse.csrf_invalid',
        userId: req.session?.userId ?? null,
        ip: req.ip ?? null,
        requestId: req.requestId,
        result: 'failure',
        details: { reason: rejection },
      });
      next(new HttpError('CSRF_INVALID', 'El token CSRF no es válido'));
      return;
    }
    next();
  };
