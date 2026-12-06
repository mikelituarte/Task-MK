import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { connectDatabase, type Database } from '#src/shared/infrastructure/database/database.js';
import { createTestApp } from '../support/app.js';

/** Health checks contra un mongod real (plan-backend §8.7, SEC-038). */
describe('health checks', () => {
  let mongod: MongoMemoryServer;
  let database: Database;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    database = await connectDatabase(mongod.getUri('taskmk'), { serverSelectionTimeoutMs: 1_000, pingTimeoutMs: 500 });
  });

  afterAll(async () => {
    await database.close();
    await mongod.stop();
  });

  it('con la base de datos disponible: 200 en /health (con db) y en /api/v1/health (sin db)', async () => {
    const { app } = createTestApp({ health: database });
    const internal = await request(app).get('/health');
    expect(internal.status).toBe(200);
    expect(internal.body).toEqual({ status: 'ok', db: 'up' });
    const external = await request(app).get('/api/v1/health');
    expect(external.status).toBe(200);
    expect(external.body).toEqual({ status: 'ok' });
  });

  it('la base de datos es la del path del URI', () => {
    expect(database.db.databaseName).toBe('taskmk');
  });

  it('sin base de datos: 503 en ambas, y /api/v1/health nunca incluye db', async () => {
    const { app } = createTestApp({ health: database });
    await mongod.stop({ doCleanup: false });
    try {
      const internal = await request(app).get('/health');
      expect(internal.status).toBe(503);
      expect(internal.body).toEqual({ status: 'error', db: 'down' });
      const external = await request(app).get('/api/v1/health');
      expect(external.status).toBe(503);
      expect(external.body).toEqual({ status: 'error' });
    } finally {
      await mongod.start(true);
    }
  });
});
