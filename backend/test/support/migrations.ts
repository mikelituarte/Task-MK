import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import type { Db, MongoClient } from 'mongodb';

/**
 * Migraciones reales de infrastructure/mongodb/migrations/ (plan-backend F2, B14).
 * Se cargan con `require` de Node, porque son CommonJS, y se aplican invocando
 * `up(db, client)` en orden de nombre. El backend no depende de migrate-mongo.
 */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../../../infrastructure/mongodb/migrations/', import.meta.url));

const MIGRATION_FILE = /^\d{14}-[a-z0-9-]+\.js$/;

export interface Migration {
  name: string;
  up(db: Db, client: MongoClient): Promise<void>;
  down(db: Db, client: MongoClient): Promise<void>;
}

const requireMigration = createRequire(MIGRATIONS_DIR);

const isMigration = (value: unknown): value is Omit<Migration, 'name'> =>
  typeof value === 'object' &&
  value !== null &&
  'up' in value &&
  typeof value.up === 'function' &&
  'down' in value &&
  typeof value.down === 'function';

export const loadMigrations = (): Migration[] =>
  readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.js'))
    .sort()
    .map((file) => {
      if (!MIGRATION_FILE.test(file)) {
        throw new Error(`${file}: el nombre no sigue YYYYMMDDHHmmss-descripcion.js`);
      }
      const loaded: unknown = requireMigration(`./${file}`);
      if (!isMigration(loaded)) {
        throw new Error(`${file}: no exporta up(db, client) y down(db, client)`);
      }
      return { name: file, up: loaded.up.bind(loaded), down: loaded.down.bind(loaded) };
    });

export const applyMigrations = async (db: Db, client: MongoClient): Promise<void> => {
  for (const migration of loadMigrations()) {
    await migration.up(db, client);
  }
};
