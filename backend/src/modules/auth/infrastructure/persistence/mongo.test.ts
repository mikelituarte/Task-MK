import { ObjectId, type Db } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EmailAlreadyRegisteredError } from '#src/modules/auth/domain/errors.js';
import { MongoAccountTokenRepository } from '#src/modules/auth/infrastructure/persistence/MongoAccountTokenRepository.js';
import { MongoLoginThrottle } from '#src/modules/auth/infrastructure/persistence/MongoLoginThrottle.js';
import { MongoRefreshTokenRepository } from '#src/modules/auth/infrastructure/persistence/MongoRefreshTokenRepository.js';
import { MongoUserRepository } from '#src/modules/auth/infrastructure/persistence/MongoUserRepository.js';
import { migratedDatabase, startMongo, type TestMongo } from '../../../../../test/support/mongo.js';

const SECRET = 'test-login-throttle-secret-0123456789ab';
const NOW = new Date('2026-12-06T10:00:00.000Z');
const later = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

describe('repositorios Mongo de auth', () => {
  let mongo: TestMongo;
  let db: Db;

  beforeAll(async () => {
    mongo = await startMongo();
    db = await migratedDatabase(mongo);
  });

  afterAll(async () => {
    await mongo.stop();
  });

  describe('MongoRefreshTokenRepository', () => {
    const family = () => ({
      familyId: new ObjectId().toHexString(),
      userId: new ObjectId().toHexString(),
      expiresAt: later(3600),
      familyExpiresAt: later(86_400),
    });

    it('guarda solo el hash, con los campos de estado explícitos a null', async () => {
      const repo = new MongoRefreshTokenRepository(db);
      const token = await repo.insert({ ...family(), tokenHash: 'a'.repeat(64) });
      const doc = await db.collection('refresh_tokens').findOne({ _id: new ObjectId(token.id) });
      expect(doc).toEqual({
        _id: expect.any(ObjectId) as unknown,
        familyId: expect.any(ObjectId) as unknown,
        userId: expect.any(ObjectId) as unknown,
        tokenHash: 'a'.repeat(64),
        rotatedAt: null,
        revokedAt: null,
        expiresAt: later(3600),
        familyExpiresAt: later(86_400),
      });
    });

    it('markRotated: de 20 llamadas simultáneas, solo una rota el token', async () => {
      const repo = new MongoRefreshTokenRepository(db);
      for (let round = 0; round < 5; round += 1) {
        const tokenHash = new ObjectId().toHexString().padEnd(64, '0');
        await repo.insert({ ...family(), tokenHash });
        const results = await Promise.all(Array.from({ length: 20 }, () => repo.markRotated(tokenHash, NOW)));
        expect(results.filter(Boolean)).toHaveLength(1);
      }
    });

    it('markRotated no rota tokens revocados ni caducados (filtra por expiresAt aunque el TTL no haya actuado)', async () => {
      const repo = new MongoRefreshTokenRepository(db);
      const expired = await repo.insert({ ...family(), tokenHash: 'b'.repeat(64), expiresAt: later(-1) });
      expect(await repo.markRotated(expired.tokenHash, NOW)).toBe(false);
      const revoked = await repo.insert({ ...family(), tokenHash: 'c'.repeat(64) });
      await repo.revokeById(revoked.id, NOW);
      expect(await repo.markRotated(revoked.tokenHash, NOW)).toBe(false);
    });

    it('revokeFamily es idempotente; isFamilyRevoked y findCurrentInFamily lo reflejan', async () => {
      const repo = new MongoRefreshTokenRepository(db);
      const base = family();
      await repo.insert({ ...base, tokenHash: 'd'.repeat(64) });
      await repo.insert({ ...base, tokenHash: 'e'.repeat(64) });
      expect(await repo.isFamilyRevoked(base.familyId)).toBe(false);
      expect(await repo.findCurrentInFamily(base.familyId, NOW)).not.toBeNull();
      await repo.revokeFamily(base.familyId, NOW);
      await repo.revokeFamily(base.familyId, later(10));
      const docs = await db
        .collection('refresh_tokens')
        .find({ familyId: new ObjectId(base.familyId) })
        .toArray();
      expect(docs.map((doc) => doc['revokedAt'] as unknown)).toEqual([NOW, NOW]);
      expect(await repo.isFamilyRevoked(base.familyId)).toBe(true);
      expect(await repo.findCurrentInFamily(base.familyId, NOW)).toBeNull();
      expect(await repo.findCurrentInFamily('no-es-un-id', NOW)).toBeNull();
    });
  });

  describe('MongoUserRepository', () => {
    it('busca por email e id, tolera ids sin formato y actualiza el hash con $set', async () => {
      const _id = new ObjectId();
      await db.collection('users').insertOne({
        _id,
        email: 'repo@example.com',
        name: 'Repo',
        passwordHash: 'hash-antiguo',
        disabledAt: null,
        anonymizedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
        campoFuturo: 'se ignora',
      });
      const repo = new MongoUserRepository(db);
      const user = await repo.findByEmail('repo@example.com');
      expect(user).toEqual({
        id: _id.toHexString(),
        email: 'repo@example.com',
        name: 'Repo',
        passwordHash: 'hash-antiguo',
        disabledAt: null,
        anonymizedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
      });
      expect(await repo.findById(_id.toHexString())).toEqual(user);
      expect(await repo.findById('{"$ne":null}')).toBeNull();
      await repo.updatePasswordHash(_id.toHexString(), 'hash-nuevo', later(1));
      expect(await db.collection('users').findOne({ _id })).toMatchObject({
        passwordHash: 'hash-nuevo',
        updatedAt: later(1),
        campoFuturo: 'se ignora',
      });
    });
  });

  describe('MongoLoginThrottle', () => {
    it('clave HMAC del email: login_attempts no guarda el email', async () => {
      const throttle = new MongoLoginThrottle(db, SECRET);
      await throttle.recordFailure('hmac@example.com', NOW);
      const docs = await db.collection('login_attempts').find({}).toArray();
      expect(JSON.stringify(docs)).not.toContain('hmac@example.com');
      expect(docs[0]).toMatchObject({ key: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown, failures: 1 });
    });

    it('escala 1, 2, 4, 8 y 15 minutos desde 5 fallos, con expiresAt a 24 h del último', async () => {
      const throttle = new MongoLoginThrottle(db, SECRET);
      const email = 'escala@example.com';
      let now = NOW;
      for (let i = 0; i < 4; i += 1) {
        await throttle.recordFailure(email, now);
        expect(await throttle.retryAfterSeconds(email, now)).toBeNull();
      }
      for (const minutes of [1, 2, 4, 8, 15, 15]) {
        await throttle.recordFailure(email, now);
        expect(await throttle.retryAfterSeconds(email, now)).toBe(minutes * 60);
        now = new Date(now.getTime() + minutes * 60_000);
        expect(await throttle.retryAfterSeconds(email, now)).toBeNull();
      }
      const doc = await db.collection('login_attempts').findOne({ failures: 10 });
      expect(doc?.['expiresAt']).toEqual(new Date(now.getTime() - 15 * 60_000 + 86_400_000));
      await throttle.reset(email);
      expect(await throttle.retryAfterSeconds(email, now)).toBeNull();
    });

    it('un registro caducado no cuenta aunque el TTL aún no lo haya borrado', async () => {
      const throttle = new MongoLoginThrottle(db, SECRET);
      const email = 'caducado@example.com';
      for (let i = 0; i < 5; i += 1) {
        await throttle.recordFailure(email, NOW);
      }
      const nextDay = later(86_400);
      expect(await throttle.retryAfterSeconds(email, nextDay)).toBeNull();
      await throttle.recordFailure(email, nextDay);
      expect(await throttle.retryAfterSeconds(email, nextDay)).toBeNull();
    });

    it('fallos simultáneos se cuentan todos (upsert con reintento)', async () => {
      const throttle = new MongoLoginThrottle(db, SECRET);
      const email = 'concurrente@example.com';
      await Promise.all(Array.from({ length: 8 }, () => throttle.recordFailure(email, NOW)));
      const docs = await db
        .collection('login_attempts')
        .find({ failures: { $gte: 8 } })
        .toArray();
      expect(docs.map((doc) => doc['failures'] as unknown)).toContain(8);
    });
  });

  describe('MongoAccountTokenRepository (D-38)', () => {
    it('de 20 consumos simultáneos solo uno gana; caducado, usado o de otro tipo no se encuentra', async () => {
      const repo = new MongoAccountTokenRepository(db);
      for (let round = 0; round < 5; round += 1) {
        const tokenHash = new ObjectId().toHexString().padEnd(64, '1');
        await repo.insert({ tokenHash, type: 'invite', email: 'alta@example.com', expiresAt: later(3600) });
        expect(await repo.findUsable(tokenHash, 'password_reset', NOW)).toBeNull();
        expect(await repo.findUsable(tokenHash, 'invite', NOW)).toMatchObject({ email: 'alta@example.com' });
        const results = await Promise.all(Array.from({ length: 20 }, () => repo.consume(tokenHash, 'invite', NOW)));
        expect(results.filter(Boolean)).toHaveLength(1);
        expect(await repo.findUsable(tokenHash, 'invite', NOW)).toBeNull();
      }
      const expired = '2'.repeat(64);
      await repo.insert({ tokenHash: expired, type: 'invite', email: 'x@example.com', expiresAt: later(-1) });
      expect(await repo.findUsable(expired, 'invite', NOW)).toBeNull();
      expect(await repo.consume(expired, 'invite', NOW)).toBe(false);
      expect(await db.collection('account_tokens').findOne({ tokenHash: expired })).toMatchObject({ usedAt: null });
    });
  });

  describe('altas y revocación por usuario', () => {
    it('create: el índice único da EmailAlreadyRegisteredError; campos de estado a null', async () => {
      const repo = new MongoUserRepository(db);
      const user = await repo.create({ email: 'unico@example.com', name: 'Único', passwordHash: 'h', now: NOW });
      expect(await db.collection('users').findOne({ _id: new ObjectId(user.id) })).toMatchObject({
        disabledAt: null,
        anonymizedAt: null,
        createdAt: NOW,
      });
      await expect(
        repo.create({ email: 'unico@example.com', name: 'Otro', passwordHash: 'h', now: NOW }),
      ).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);
      await repo.setDisabledAt(user.id, NOW, later(1));
      expect((await repo.findById(user.id))?.disabledAt).toEqual(NOW);
      await repo.setDisabledAt(user.id, null, later(2));
      expect((await repo.findById(user.id))?.disabledAt).toBeNull();
    });

    it('revokeAllForUser revoca todas las familias del usuario salvo la indicada, y no toca las de otros', async () => {
      const repo = new MongoRefreshTokenRepository(db);
      const userId = new ObjectId().toHexString();
      const other = new ObjectId().toHexString();
      const families = [new ObjectId().toHexString(), new ObjectId().toHexString(), new ObjectId().toHexString()];
      for (const [index, familyId] of families.entries()) {
        await repo.insert({
          familyId,
          userId,
          tokenHash: `u${index}`.padEnd(64, '3'),
          expiresAt: later(60),
          familyExpiresAt: later(600),
        });
      }
      const foreign = new ObjectId().toHexString();
      await repo.insert({
        familyId: foreign,
        userId: other,
        tokenHash: '4'.repeat(64),
        expiresAt: later(60),
        familyExpiresAt: later(600),
      });
      await repo.revokeAllForUser(userId, NOW, families[2]);
      expect(await repo.isFamilyRevoked(families[0] ?? '')).toBe(true);
      expect(await repo.isFamilyRevoked(families[1] ?? '')).toBe(true);
      expect(await repo.isFamilyRevoked(families[2] ?? '')).toBe(false);
      await repo.revokeAllForUser(userId, NOW);
      expect(await repo.isFamilyRevoked(families[2] ?? '')).toBe(true);
      expect(await repo.isFamilyRevoked(foreign)).toBe(false);
    });
  });
});
