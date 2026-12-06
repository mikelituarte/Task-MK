import type { Id } from '#src/shared/domain/types.js';

/** Usuario autenticado de la petición. Lo fija la lectura de sesión (F3). */
export interface RequestActor {
  userId: Id;
}

/** Entrada validada por `validate`. Express 5 no deja reasignar `req.query` (plan-backend §3.7). */
export interface ValidatedInput {
  body?: unknown;
  params?: unknown;
  query?: unknown;
}

declare module 'express-serve-static-core' {
  interface Request {
    /** Generado siempre por el backend; el `X-Request-Id` de la petición se ignora (D-39). */
    requestId: string;
    validated: ValidatedInput;
    actor?: RequestActor;
  }
}
