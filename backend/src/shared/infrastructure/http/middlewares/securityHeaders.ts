import type { RequestHandler } from 'express';
import helmet from 'helmet';

/**
 * Cabeceras de seguridad de la API (plan-backend §8.6, SEC-012): CSP `default-src 'none'`
 * y sin HSTS, que define Caddy (D-31).
 */
export const securityHeaders = (): RequestHandler =>
  helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"] } },
    strictTransportSecurity: false,
  });

/** `Cache-Control: no-store` en toda respuesta de `/api` y `/health` (SEC-043). */
export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};
