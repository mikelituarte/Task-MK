import type { Db } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { indexDifferences } from '../support/indexes.js';
import { loadMigrations } from '../support/migrations.js';
import { startMongo, uniqueDatabaseName, type TestMongo } from '../support/mongo.js';

const collectionNames = async (db: Db): Promise<string[]> =>
  (await db.listCollections({}, { nameOnly: true }).toArray()).map((collection) => collection.name).sort();

describe('migraciones: up → down → up (docs/infrastructure/conventions.md)', () => {
  let mongo: TestMongo;

  beforeAll(async () => {
    mongo = await startMongo();
  });

  afterAll(async () => {
    await mongo.stop();
  });

  it('se cargan en orden de nombre: M1 y después M2', () => {
    expect(loadMigrations().map((migration) => migration.name)).toEqual([
      '20261206112917-create-collections-and-indexes.js',
      '20261206112919-add-proposed-indexes.js',
    ]);
  });

  it('cada migración se puede aplicar, revertir y volver a aplicar', async () => {
    const db = mongo.client.db(uniqueDatabaseName());
    for (const migration of loadMigrations()) {
      await migration.up(db, mongo.client);
      await migration.down(db, mongo.client);
      await migration.up(db, mongo.client);
    }
    expect(await indexDifferences(db)).toEqual([]);
  });

  it('down deshace exactamente lo que hace su up', async () => {
    const db = mongo.client.db(uniqueDatabaseName());
    const [m1, m2] = loadMigrations();
    if (m1 === undefined || m2 === undefined) {
      throw new Error('Faltan migraciones');
    }
    await m1.up(db, mongo.client);
    await m2.up(db, mongo.client);
    expect(await indexDifferences(db)).toEqual([]);

    // M2 down: solo desaparecen sus dos índices.
    await m2.down(db, mongo.client);
    expect(await indexDifferences(db)).toEqual([
      'refresh_tokens.refresh_tokens_userId: falta',
      'tasks.tasks_deletedAt_ttl: falta',
    ]);

    // M1 down: desaparecen las ocho colecciones con sus índices.
    await m1.down(db, mongo.client);
    expect(await collectionNames(db)).toEqual([]);

    await m1.up(db, mongo.client);
    await m2.up(db, mongo.client);
    expect(await indexDifferences(db)).toEqual([]);
  });
});
