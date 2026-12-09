import { pino, type DestinationStream, type Logger } from 'pino';

import type { LogLevel, NodeEnv } from '#src/shared/infrastructure/config/config.js';

export type { Logger } from 'pino';

export const REDACTED = '[REDACTED]';

/** Campos de contraseña que se redactan a cualquier profundidad razonable (SEC-040). */
const PASSWORD_FIELDS = ['password', 'passwordHash', 'currentPassword', 'newPassword'] as const;
const MAX_DEPTH = 4;

const passwordPaths = (): string[] => {
  const paths: string[] = [];
  for (let depth = 0; depth <= MAX_DEPTH; depth += 1) {
    const prefix = '*.'.repeat(depth);
    for (const field of PASSWORD_FIELDS) {
      paths.push(`${prefix}${field}`);
    }
  }
  return paths;
};

/** Rutas redactadas en todos los logs (plan-backend F1, tarea 4; REQ-I08). */
export const REDACT_PATHS: readonly string[] = [
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  ...passwordPaths(),
];

export interface LoggerOptions {
  level: LogLevel;
  nodeEnv: NodeEnv;
  /** Descriptor de salida: 1 (stdout, la API) o 2 (stderr, el CLI, cuyo stdout es solo el enlace). */
  fd?: 1 | 2;
}

/**
 * JSON en producción y tests; legible (pino-pretty) solo en desarrollo.
 * `destination` permite capturar la salida en tests.
 */
export const createLogger = (options: LoggerOptions, destination?: DestinationStream): Logger => {
  const stream =
    destination ??
    (options.nodeEnv === 'development'
      ? pino.transport({ target: 'pino-pretty', options: { destination: options.fd ?? 1 } })
      : pino.destination(options.fd ?? 1));
  return pino(
    {
      level: options.level,
      redact: { paths: [...REDACT_PATHS], censor: REDACTED },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
    },
    stream,
  );
};
