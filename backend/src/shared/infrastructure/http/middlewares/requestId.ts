import { randomUUID } from 'node:crypto';

import type { RequestHandler } from 'express';

/** Genera siempre el identificador de petición y lo devuelve en `X-Request-Id` (D-39). */
export const requestId: RequestHandler = (req, res, next) => {
  req.requestId = randomUUID();
  req.validated = {};
  res.setHeader('X-Request-Id', req.requestId);
  next();
};
