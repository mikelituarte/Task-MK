import type { RequestHandler } from 'express';
import type { ZodError, ZodType } from 'zod';

import { HttpError, type ErrorDetail } from '#src/shared/infrastructure/http/errors/HttpError.js';

export interface RequestSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

type Part = keyof RequestSchemas;
const PARTS: readonly Part[] = ['params', 'query', 'body'];

const valueAt = (root: unknown, path: readonly PropertyKey[]): unknown => {
  let current: unknown = root;
  for (const key of path) {
    if (current === null || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<PropertyKey, unknown>)[key];
  }
  return current;
};

/**
 * Mensajes propios en español. Nunca se usan los de Zod, que pueden citar valores o claves
 * enviadas por el usuario (plan-backend §8.3).
 */
const messageFor = (issue: ZodError['issues'][number], input: unknown): string => {
  switch (issue.code) {
    case 'invalid_type':
      return valueAt(input, issue.path) === undefined ? 'Campo obligatorio' : 'Tipo de dato no válido';
    case 'too_small':
      return 'Por debajo del mínimo permitido';
    case 'too_big':
      return 'Por encima del máximo permitido';
    case 'invalid_format':
      return 'Formato no válido';
    case 'invalid_value':
      return 'Valor no permitido';
    case 'unrecognized_keys':
      return 'Contiene campos no permitidos';
    case 'custom':
      // Mensajes escritos en los esquemas del propio backend.
      return issue.message;
    default:
      return 'Valor no válido';
  }
};

const fieldFor = (part: Part, path: readonly PropertyKey[]): string => {
  const keys = path.map(String);
  if (keys.length === 0) {
    return part;
  }
  return part === 'body' ? keys.join('.') : [part, ...keys].join('.');
};

/**
 * Valida `params`, `query` y `body` y guarda el resultado en `req.validated`.
 * Cualquier fallo responde 400 `VALIDATION_ERROR` con `details` sin valores.
 */
export const validate =
  (schemas: RequestSchemas): RequestHandler =>
  (req, _res, next) => {
    const details: ErrorDetail[] = [];
    const validated: Record<string, unknown> = {};
    for (const part of PARTS) {
      const schema = schemas[part];
      if (schema === undefined) {
        continue;
      }
      const input: unknown = req[part];
      const result = schema.safeParse(input);
      if (result.success) {
        validated[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          details.push({ field: fieldFor(part, issue.path), message: messageFor(issue, input) });
        }
      }
    }
    if (details.length > 0) {
      next(new HttpError('VALIDATION_ERROR', 'La petición no es válida', details));
      return;
    }
    req.validated = validated;
    next();
  };
