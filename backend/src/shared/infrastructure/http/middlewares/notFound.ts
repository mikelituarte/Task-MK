import type { RequestHandler } from 'express';

import { HttpError } from '#src/shared/infrastructure/http/errors/HttpError.js';

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new HttpError('NOT_FOUND', 'La ruta no existe'));
};
