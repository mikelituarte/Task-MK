import type { IncomingMessage } from 'node:http';

import type { Request } from 'express';
import { pinoHttp, type HttpLogger } from 'pino-http';

import type { Logger } from '#src/shared/infrastructure/logger/logger.js';

/** Log de cada petición, con el `requestId` generado y la IP según `trust proxy` (B9). */
export const createHttpLogger = (logger: Logger): HttpLogger =>
  pinoHttp({
    logger,
    genReqId: (req: IncomingMessage) => (req as Request).requestId,
    customProps: (req: IncomingMessage) => ({
      requestId: (req as Request).requestId,
      ip: (req as Request).ip ?? null,
    }),
    customLogLevel: (_req, res, err) => {
      if (err !== undefined || res.statusCode >= 500) {
        return 'error';
      }
      return res.statusCode >= 400 ? 'warn' : 'info';
    },
  });
