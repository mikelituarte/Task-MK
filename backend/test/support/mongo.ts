import { randomBytes } from 'node:crypto';

import { MongoClient, type Db } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { applyMigrations } from './migrations.js';

/**
 * mongod temporal para tests de integración (plan-backend §7). La versión del binario
 * está fijada en package.json (config.mongodbMemoryServer.version = 8.0.38), la misma
 * que `mongo` en docs/infrastructure/stack.md. Sin replica set, como producción.
 */

export const ROOT_USER = 'root';
const ROOT_PASSWORD = randomBytes(24).toString('hex');

export interface TestMongo {
  server: MongoMemoryServer;
  /** Cliente con privilegios de administración (como `migrate` o root). */
  client: MongoClient;
  /** URI sin base de datos ni credenciales: añade el path y, si hay auth, el usuario. */
  uriFor(database: string, credentials?: { user: string; password: string }): string;
  stop(): Promise<void>;
}

export interface TestMongoOptions {
  /** Arranca mongod con autenticación y un usuario root (REQ-I04, D-19). */
  auth?: boolean;
  /** Argumentos extra de mongod, p. ej. `--noscripting` como en producción. */
  args?: string[];
}

export const startMongo = async (options: TestMongoOptions = {}): Promise<TestMongo> => {
  const server = await MongoMemoryServer.create({
    ...(options.auth === true
      ? { auth: { enable: true, customRootName: ROOT_USER, customRootPwd: ROOT_PASSWORD } }
      : {}),
    ...(options.args === undefined ? {} : { instance: { args: options.args } }),
  });
  const base = new URL(server.getUri());
  const uriFor = (database: string, credentials?: { user: string; password: string }): string => {
    const url = new URL(base);
    url.pathname = `/${database}`;
    if (credentials !== undefined) {
      url.username = encodeURIComponent(credentials.user);
      url.password = encodeURIComponent(credentials.password);
    }
    return url.toString();
  };
  const client = await MongoClient.connect(
    options.auth === true ? uriFor('admin', { user: ROOT_USER, password: ROOT_PASSWORD }) : uriFor('admin'),
  );
  return {
    server,
    client,
    uriFor,
    stop: async () => {
      await client.close();
      await server.stop();
    },
  };
};

/** Nombre de base de datos único: una por fichero de test. */
export const uniqueDatabaseName = (prefix = 'taskmk_test'): string => `${prefix}_${randomBytes(6).toString('hex')}`;

/** Crea una base de datos vacía con las migraciones reales aplicadas. */
export const migratedDatabase = async (mongo: TestMongo, name = uniqueDatabaseName()): Promise<Db> => {
  const db = mongo.client.db(name);
  await applyMigrations(db, mongo.client);
  return db;
};
