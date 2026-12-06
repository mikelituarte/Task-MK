import { randomBytes } from 'node:crypto';

import { MongoClient, MongoServerError, ObjectId, type Db } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { COLLECTIONS } from '../support/indexes.js';
import { migratedDatabase, startMongo, uniqueDatabaseName, type TestMongo } from '../support/mongo.js';

/**
 * REQ-I04 según D-19: mongod temporal con autenticación y un rol con los mismos
 * privilegios que `taskmkApp` de infrastructure/mongodb/init.js (find, insert, update y
 * remove sobre la base de la aplicación). La comprobación contra el init.js real es de
 * infraestructura (plan-infrastructure S-33).
 */
const APP_ACTIONS = ['find', 'insert', 'update', 'remove'];
const UNAUTHORIZED = 13;

const expectUnauthorized = async (operation: () => Promise<unknown>): Promise<void> => {
  const error: unknown = await operation().catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(MongoServerError);
  expect((error as MongoServerError).code).toBe(UNAUTHORIZED);
};

const documentFor = (collection: string): Record<string, unknown> => {
  const now = new Date();
  switch (collection) {
    case 'users':
      return { email: 'ana@example.test', name: 'Ana', disabledAt: null, anonymizedAt: null, createdAt: now };
    case 'account_tokens':
    case 'refresh_tokens':
      return { tokenHash: randomBytes(32).toString('hex'), expiresAt: new Date(now.getTime() + 60_000) };
    case 'login_attempts':
      return { key: randomBytes(32).toString('hex'), failures: 1, expiresAt: new Date(now.getTime() + 60_000) };
    case 'projects':
      return { key: 'WEB', name: 'Web', members: [], archived: false };
    case 'project_invitations':
      return { projectId: new ObjectId(), email: 'luis@example.test', status: 'pending' };
    case 'tasks':
      return { projectId: new ObjectId(), code: 'WEB-1', title: 'Tarea', deletedAt: null };
    case 'counters':
      return { _id: new ObjectId(), seq: 1 };
    default:
      throw new Error(`Colección sin documento de prueba: ${collection}`);
  }
};

describe('REQ-I04: el rol de app no puede cambiar el esquema', () => {
  let mongo: TestMongo;
  let appClient: MongoClient;
  let appDb: Db;

  beforeAll(async () => {
    mongo = await startMongo({ auth: true });
    const name = uniqueDatabaseName();
    // Las migraciones las aplica un usuario con privilegios, como `migrate`.
    const adminView = await migratedDatabase(mongo, name);
    const password = randomBytes(24).toString('hex');
    await adminView.command({
      createRole: 'taskmkApp',
      privileges: [{ resource: { db: name, collection: '' }, actions: APP_ACTIONS }],
      roles: [],
    });
    await adminView.command({ createUser: 'app', pwd: password, roles: [{ role: 'taskmkApp', db: name }] });

    appClient = await MongoClient.connect(mongo.uriFor(name, { user: 'app', password }));
    appDb = appClient.db();
    expect(appDb.databaseName).toBe(name);
  });

  afterAll(async () => {
    await appClient.close();
    await mongo.stop();
  });

  it.each(COLLECTIONS)('app puede insertar, leer, actualizar y borrar en %s', async (collection) => {
    const documents = appDb.collection(collection);
    const { insertedId } = await documents.insertOne(documentFor(collection));
    expect(await documents.countDocuments({ _id: insertedId })).toBe(1);
    await documents.updateOne({ _id: insertedId }, { $set: { updatedAt: new Date() } });
    await documents.deleteOne({ _id: insertedId });
  });

  it('app no puede borrar colecciones (drop)', async () => {
    await expectUnauthorized(() => appDb.collection('tasks').drop());
  });

  it('app no puede crear índices (createIndex)', async () => {
    await expectUnauthorized(() => appDb.collection('tasks').createIndex({ title: 1 }));
  });

  it('app no puede borrar índices ni la base de datos', async () => {
    await expectUnauthorized(() => appDb.collection('users').dropIndex('users_email_unique'));
    await expectUnauthorized(() => appDb.dropDatabase());
  });

  it('app no puede listar índices', async () => {
    await expectUnauthorized(() => appDb.collection('tasks').listIndexes().toArray());
  });
});
