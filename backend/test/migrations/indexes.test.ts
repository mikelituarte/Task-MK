import { MongoServerError, ObjectId, type Db } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { COLLECTIONS, indexDifferences } from '../support/indexes.js';
import { migratedDatabase, startMongo, type TestMongo } from '../support/mongo.js';

const DUPLICATE_KEY = 11000;

const expectDuplicateKey = async (operation: Promise<unknown>): Promise<void> => {
  const error: unknown = await operation.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(MongoServerError);
  expect((error as MongoServerError).code).toBe(DUPLICATE_KEY);
};

describe('migraciones M1 y M2: colecciones e índices (plan-backend §4.4)', () => {
  let mongo: TestMongo;
  let db: Db;

  beforeAll(async () => {
    mongo = await startMongo();
    db = await migratedDatabase(mongo);
  });

  afterAll(async () => {
    await mongo.stop();
  });

  it('crea de forma explícita las ocho colecciones, incluida counters', async () => {
    const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).sort();
    expect(names).toEqual([...COLLECTIONS].sort());
  });

  it('cada índice existe con su nombre y sus opciones, y no hay otros', async () => {
    expect(await indexDifferences(db)).toEqual([]);
  });

  it('la comprobación falla si se elimina un índice', async () => {
    const scratch = await migratedDatabase(mongo);
    await scratch.collection('tasks').dropIndex('tasks_project_status');
    expect(await indexDifferences(scratch)).toEqual(['tasks.tasks_project_status: falta']);
    await scratch.dropDatabase();
  });

  it('la comprobación falla si cambia una opción', async () => {
    const scratch = await migratedDatabase(mongo);
    await scratch.collection('users').dropIndex('users_email_unique');
    await scratch.collection('users').createIndex({ email: 1 }, { name: 'users_email_unique' });
    expect(await indexDifferences(scratch)).toEqual([expect.stringMatching(/^users\.users_email_unique: /)]);
    await scratch.dropDatabase();
  });

  it('dos users con el mismo email: clave duplicada', async () => {
    const users = db.collection('users');
    await users.insertOne({ email: 'ana@example.test', name: 'Ana' });
    await expectDuplicateKey(users.insertOne({ email: 'ana@example.test', name: 'Otra Ana' }));
  });

  it('dos tareas con el mismo { projectId, code }: clave duplicada, aunque una esté eliminada', async () => {
    const tasks = db.collection('tasks');
    const projectId = new ObjectId();
    await tasks.insertOne({ projectId, code: 'WEB-1', title: 'Eliminada', deletedAt: new Date() });
    await expectDuplicateKey(tasks.insertOne({ projectId, code: 'WEB-1', title: 'Nueva', deletedAt: null }));
    await tasks.insertOne({ projectId: new ObjectId(), code: 'WEB-1', title: 'Otro proyecto', deletedAt: null });
  });

  it('dos invitaciones pending iguales: clave duplicada; con una no pending, se admiten', async () => {
    const invitations = db.collection('project_invitations');
    const projectId = new ObjectId();
    const email = 'luis@example.test';
    await invitations.insertOne({ projectId, email, status: 'pending' });
    await expectDuplicateKey(invitations.insertOne({ projectId, email, status: 'pending' }));

    const other = new ObjectId();
    await invitations.insertOne({ projectId: other, email, status: 'declined' });
    await invitations.insertOne({ projectId: other, email, status: 'cancelled' });
    await invitations.insertOne({ projectId: other, email, status: 'pending' });
    await expectDuplicateKey(invitations.insertOne({ projectId: other, email, status: 'pending' }));
  });

  it('dos proyectos con la misma key, dos tokens con el mismo hash o dos login_attempts con la misma key: clave duplicada', async () => {
    await db.collection('projects').insertOne({ key: 'WEB' });
    await expectDuplicateKey(db.collection('projects').insertOne({ key: 'WEB' }));
    for (const collection of ['account_tokens', 'refresh_tokens']) {
      await db.collection(collection).insertOne({ tokenHash: 'h1' });
      await expectDuplicateKey(db.collection(collection).insertOne({ tokenHash: 'h1' }));
    }
    await db.collection('login_attempts').insertOne({ key: 'k1' });
    await expectDuplicateKey(db.collection('login_attempts').insertOne({ key: 'k1' }));
  });
});
