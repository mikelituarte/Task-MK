import type { Request } from 'express';

import type { AuditContext } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';
import { HttpError } from '#src/shared/infrastructure/http/errors/HttpError.js';

/** Usuario de la sesión. Las rutas de `projects` exigen sesión: sin actor, 401. */
export const actorOf = (req: Request): Id => {
  if (req.actor === undefined) {
    throw new HttpError('UNAUTHENTICATED', 'Necesitas iniciar sesión');
  }
  return req.actor.userId;
};

export const auditOf = (req: Request): AuditContext => ({ ip: req.ip ?? null, requestId: req.requestId });
