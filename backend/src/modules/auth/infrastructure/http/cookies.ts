import type { CookieOptions, Request, Response } from 'express';

import type { IssuedCookie, IssuedSession } from '#src/modules/auth/application/SessionIssuer.js';

/**
 * Cookies de sesión (plan-backend §8.4; SEC-031). Con `COOKIE_SECURE=true` llevan los prefijos
 * `__Secure-` y `__Host-`. Siempre `HttpOnly`, `SameSite=Strict` y sin `Domain`. La limpieza
 * repite `Path` y atributos.
 */
export type SessionCookie = 'access' | 'refresh' | 'csrf';

export const COOKIE_PATHS: Readonly<Record<SessionCookie, string>> = {
  access: '/api',
  refresh: '/api/v1/auth',
  csrf: '/',
};

export const cookieNames = (secure: boolean): Readonly<Record<SessionCookie, string>> =>
  secure
    ? { access: '__Secure-access_token', refresh: '__Secure-refresh_token', csrf: '__Host-csrf_token' }
    : { access: 'access_token', refresh: 'refresh_token', csrf: 'csrf_token' };

export class SessionCookies {
  readonly names: Readonly<Record<SessionCookie, string>>;

  constructor(private readonly secure: boolean) {
    this.names = cookieNames(secure);
  }

  /** Valor de la cookie si es un string no vacío (cookie-parser puede devolver objetos con `j:`). */
  read(req: Request, cookie: SessionCookie): string | undefined {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const value = cookies?.[this.names[cookie]];
    return typeof value === 'string' && value !== '' ? value : undefined;
  }

  set(res: Response, cookie: SessionCookie, issued: IssuedCookie): void {
    res.cookie(this.names[cookie], issued.value, { ...this.attributes(cookie), maxAge: issued.maxAgeSeconds * 1000 });
  }

  /** Access y refresh (login, register, refresh). */
  setSession(res: Response, session: IssuedSession): void {
    this.set(res, 'access', session.access);
    this.set(res, 'refresh', session.refresh);
  }

  clear(res: Response, ...cookies: SessionCookie[]): void {
    for (const cookie of cookies) {
      res.clearCookie(this.names[cookie], this.attributes(cookie));
    }
  }

  private attributes(cookie: SessionCookie): CookieOptions {
    return { httpOnly: true, sameSite: 'strict', secure: this.secure, path: COOKIE_PATHS[cookie] };
  }
}
