import type { ErrorRequestHandler } from 'express';

import { DomainError } from '#src/shared/domain/DomainError.js';
import {
  ERROR_STATUS,
  HttpError,
  isErrorCode,
  type ErrorBody,
  type ErrorCode,
  type ErrorDetail,
} from '#src/shared/infrastructure/http/errors/HttpError.js';

interface MappedError {
  code: ErrorCode;
  message: string;
  details: ErrorDetail[];
  retryAfterSeconds?: number;
}

const INTERNAL: MappedError = { code: 'INTERNAL_ERROR', message: 'Error interno del servidor', details: [] };

/** Errores de `express.json` (body-parser): tienen `type` y `status`. */
const bodyParserErrorType = (error: unknown): string | undefined => {
  if (typeof error === 'object' && error !== null && 'type' in error && typeof error.type === 'string') {
    return 'status' in error && typeof error.status === 'number' ? error.type : undefined;
  }
  return undefined;
};

const mapError = (error: unknown): MappedError => {
  if (error instanceof HttpError) {
    return { code: error.code, message: error.message, details: error.details };
  }
  if (error instanceof DomainError) {
    // Un código de dominio fuera de la tabla de §8.3 es un fallo de programación.
    return isErrorCode(error.code) && ERROR_STATUS[error.code] < 500
      ? {
          code: error.code,
          message: error.message,
          details: [],
          ...(error.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: error.retryAfterSeconds }),
        }
      : INTERNAL;
  }
  switch (bodyParserErrorType(error)) {
    case undefined:
      return INTERNAL;
    case 'entity.too.large':
      return { code: 'PAYLOAD_TOO_LARGE', message: 'El cuerpo de la petición es demasiado grande', details: [] };
    case 'entity.parse.failed':
      return { code: 'VALIDATION_ERROR', message: 'El cuerpo de la petición no es JSON válido', details: [] };
    default:
      return { code: 'VALIDATION_ERROR', message: 'La petición no es válida', details: [] };
  }
};

/**
 * Formato único de error (plan-backend §8.3). Un 500 no filtra el mensaje ni la pila:
 * solo se registran en el log.
 */
export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const mapped = mapError(error);
  const status = ERROR_STATUS[mapped.code];
  if (status >= 500) {
    req.log.error({ err: error }, 'Error no controlado');
  }
  if (status === ERROR_STATUS.RATE_LIMITED && mapped.retryAfterSeconds !== undefined) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil(mapped.retryAfterSeconds))));
  }
  const body: ErrorBody = {
    error: { code: mapped.code, message: mapped.message, details: mapped.details, requestId: req.requestId },
  };
  res.status(status).json(body);
};
