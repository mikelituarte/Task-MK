import type { DestinationStream } from 'pino';
import { z } from 'zod';

import { createAuthAdministration } from '#src/modules/auth/index.js';
import { SystemClock } from '#src/shared/infrastructure/clock/SystemClock.js';
import { ConfigError, loadConfig } from '#src/shared/infrastructure/config/config.js';
import { connectDatabase, type Database } from '#src/shared/infrastructure/database/database.js';
import { DomainError } from '#src/shared/domain/DomainError.js';
import { createLogger } from '#src/shared/infrastructure/logger/logger.js';
import { PinoSecurityEventLogger } from '#src/shared/infrastructure/logger/PinoSecurityEventLogger.js';

/**
 * Comandos de administración (plan-backend §8.12; S-09, S-12). Contrato de salida:
 * - `invite-user` y `reset-password`: stdout lleva solo el enlace, en una línea;
 * - `disable-user` y `enable-user`: stdout lleva una confirmación;
 * - logs, eventos y errores van a stderr (D-15), nunca a stdout;
 * - código 0 si va bien; 1 si falla la operación; 2 si el uso no es válido.
 *
 * Usa la misma validación de configuración que la API. No escribe en disco: funciona con
 * `read_only` y `tmpfs` solo en `/tmp`.
 */

export const CLI_COMMANDS = ['invite-user', 'reset-password', 'disable-user', 'enable-user'] as const;
export type CliCommand = (typeof CLI_COMMANDS)[number];

export const EXIT_OK = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;

const USAGE = `Uso: <cli> <${CLI_COMMANDS.join('|')}> <email>`;

const emailSchema = z.email().max(254);

export interface CliOutput {
  write(chunk: string): unknown;
}

export interface CliIo {
  stdout: CliOutput;
  stderr: CliOutput;
  /** Destino del logger; por defecto, stderr del proceso. Los tests lo capturan. */
  logDestination?: DestinationStream;
}

const isCommand = (value: string | undefined): value is CliCommand => CLI_COMMANDS.some((command) => command === value);

export const runCli = async (
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  io: CliIo,
): Promise<number> => {
  const [command, email, ...rest] = args;
  if (!isCommand(command) || email === undefined || rest.length > 0) {
    io.stderr.write(`${USAGE}\n`);
    return EXIT_USAGE;
  }
  if (!emailSchema.safeParse(email).success) {
    io.stderr.write('El email no es válido\n');
    return EXIT_USAGE;
  }

  let config;
  try {
    config = loadConfig(env);
  } catch (error) {
    // ConfigError nunca incluye valores.
    io.stderr.write(`${error instanceof ConfigError ? error.message : 'Configuración inválida'}\n`);
    return EXIT_FAILURE;
  }

  const logger = createLogger({ level: config.logLevel, nodeEnv: config.nodeEnv, fd: 2 }, io.logDestination);
  let database: Database;
  try {
    database = await connectDatabase(config.mongodbUri);
  } catch (error) {
    logger.error({ err: error }, 'No se pudo conectar con MongoDB');
    return EXIT_FAILURE;
  }

  const admin = createAuthAdministration({
    db: database.db,
    config,
    clock: new SystemClock(),
    securityEvents: new PinoSecurityEventLogger(logger),
  });
  try {
    switch (command) {
      case 'invite-user':
        io.stdout.write(`${await admin.issueInviteLink.execute({ email })}\n`);
        break;
      case 'reset-password':
        io.stdout.write(`${await admin.issuePasswordResetLink.execute({ email })}\n`);
        break;
      case 'disable-user':
        await admin.disableUser.execute({ email });
        io.stdout.write('Cuenta desactivada y sesiones revocadas\n');
        break;
      case 'enable-user':
        await admin.enableUser.execute({ email });
        io.stdout.write('Cuenta reactivada\n');
        break;
    }
    return EXIT_OK;
  } catch (error) {
    if (error instanceof DomainError) {
      io.stderr.write(`${error.message}\n`);
    } else {
      logger.error({ err: error }, 'Error en el comando de administración');
    }
    return EXIT_FAILURE;
  } finally {
    await database.close();
  }
};
