import { MongoClient, type Db } from 'mongodb';

/**
 * Cliente de MongoDB (plan-backend F1, tarea 6).
 * El backend nunca crea colecciones ni índices: lo hacen las migraciones, y el usuario
 * `app` no tiene esos privilegios (SEC-024, docs/infrastructure/mongodb.md).
 */

export interface HealthCheck {
  /** `true` si MongoDB responde a `ping` dentro del plazo. Nunca lanza. */
  ping(): Promise<boolean>;
}

export interface Database extends HealthCheck {
  readonly db: Db;
  close(): Promise<void>;
}

export interface DatabaseOptions {
  /** Plazo para elegir servidor en cada operación. */
  serverSelectionTimeoutMs: number;
  /** Plazo del `ping` de los health checks: menor que el timeout del HEALTHCHECK (5 s). */
  pingTimeoutMs: number;
}

export const DEFAULT_DATABASE_OPTIONS: DatabaseOptions = {
  serverSelectionTimeoutMs: 5_000,
  pingTimeoutMs: 2_000,
};

const withTimeout = async (operation: Promise<unknown>, timeoutMs: number): Promise<boolean> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([operation.then(() => true), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

/** Conecta y comprueba la conexión. La base de datos es la del path del URI. */
export const connectDatabase = async (
  uri: string,
  options: DatabaseOptions = DEFAULT_DATABASE_OPTIONS,
): Promise<Database> => {
  const client = new MongoClient(uri, {
    appName: 'taskmk-backend',
    serverSelectionTimeoutMS: options.serverSelectionTimeoutMs,
  });
  await client.connect();
  const db = client.db();
  await db.command({ ping: 1 });

  return {
    db,
    ping: () => withTimeout(db.command({ ping: 1 }), options.pingTimeoutMs),
    close: () => client.close(),
  };
};
