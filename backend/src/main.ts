import { createServer } from 'node:http';

import { createApp } from '#src/app.js';
import { createAuthModule } from '#src/modules/auth/index.js';
import { SystemClock } from '#src/shared/infrastructure/clock/SystemClock.js';
import { ConfigError, loadConfig, type AppConfig } from '#src/shared/infrastructure/config/config.js';
import { connectDatabase, type Database } from '#src/shared/infrastructure/database/database.js';
import { ObjectIdGenerator } from '#src/shared/infrastructure/database/ObjectIdGenerator.js';
import { DEFAULT_RATE_LIMITS } from '#src/shared/infrastructure/http/middlewares/rateLimit.js';
import { createLogger, type Logger } from '#src/shared/infrastructure/logger/logger.js';
import { PinoSecurityEventLogger } from '#src/shared/infrastructure/logger/PinoSecurityEventLogger.js';

/** Timeout de petición, acorde con `proxy_read_timeout 30s` de nginx (SEC-039). */
const REQUEST_TIMEOUT_MS = 30_000;
/** Margen para el cierre ordenado, por debajo de los 10 s de `docker stop`. */
const SHUTDOWN_TIMEOUT_MS = 8_000;

const readConfig = (): AppConfig => {
  try {
    return loadConfig(process.env);
  } catch (error) {
    // Aún no hay logger: el error va a stderr. ConfigError nunca incluye valores.
    process.stderr.write(`${error instanceof ConfigError ? error.message : 'Configuración inválida'}\n`);
    process.exit(1);
  }
};

const connect = async (config: AppConfig, logger: Logger): Promise<Database> => {
  try {
    return await connectDatabase(config.mongodbUri);
  } catch (error) {
    // El error del driver no incluye la contraseña del URI.
    logger.fatal({ err: error }, 'No se pudo conectar con MongoDB');
    process.exit(1);
  }
};

const start = async (): Promise<void> => {
  const config = readConfig();
  const logger = createLogger({ level: config.logLevel, nodeEnv: config.nodeEnv });
  const database = await connect(config, logger);

  const securityEvents = new PinoSecurityEventLogger(logger);
  const clock = new SystemClock();
  const rateLimits = DEFAULT_RATE_LIMITS;
  // Crea también el hash ficticio de Argon2 antes de aceptar peticiones (F3, tarea 2).
  const auth = await createAuthModule({
    db: database.db,
    config,
    clock,
    ids: new ObjectIdGenerator(),
    logger,
    securityEvents,
    rateLimits,
  });

  const app = createApp({
    config,
    logger,
    securityEvents,
    clock,
    health: database,
    rateLimits,
    modules: [auth.routes],
    guards: auth.guards,
    sessionReader: auth.sessionReader,
    generalRateLimitExempt: auth.generalRateLimitExempt,
  });

  const server = createServer({ requestTimeout: REQUEST_TIMEOUT_MS }, app);

  let stopping = false;
  const shutdown = (reason: string, exitCode: number): void => {
    if (stopping) {
      return;
    }
    stopping = true;
    logger.info({ reason }, 'Parada ordenada');
    setTimeout(() => {
      logger.error('La parada ordenada ha superado el plazo');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    // Deja de aceptar conexiones y espera a las peticiones en curso.
    server.close(() => {
      database
        .close()
        .catch((error: unknown) => logger.error({ err: error }, 'Error al cerrar MongoDB'))
        .finally(() => process.exit(exitCode));
    });
    server.closeIdleConnections();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM', 0));
  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('unhandledRejection', (error) => {
    logger.fatal({ err: error }, 'Promesa rechazada sin controlar');
    shutdown('unhandledRejection', 1);
  });
  process.on('uncaughtException', (error) => {
    logger.fatal({ err: error }, 'Excepción sin controlar');
    shutdown('uncaughtException', 1);
  });

  server.listen(config.port, () => {
    logger.info({ port: config.port }, 'Backend escuchando');
  });
};

await start();
