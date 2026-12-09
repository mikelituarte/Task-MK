import { ObjectId, type Collection, type Db } from 'mongodb';

import type { RefreshTokenRepository } from '#src/modules/auth/domain/ports.js';
import type { NewRefreshToken, RefreshToken } from '#src/modules/auth/domain/RefreshToken.js';
import type { Id } from '#src/shared/domain/types.js';

import { toObjectId } from '#src/modules/auth/infrastructure/persistence/objectId.js';

/** Documento de `refresh_tokens` (plan-backend §4.2). Solo se guarda el SHA-256 del token. */
export interface RefreshTokenDocument {
  _id: ObjectId;
  familyId: ObjectId;
  userId: ObjectId;
  tokenHash: string;
  rotatedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
  familyExpiresAt: Date;
}

const toRefreshToken = (doc: RefreshTokenDocument): RefreshToken => ({
  id: doc._id.toHexString(),
  familyId: doc.familyId.toHexString(),
  userId: doc.userId.toHexString(),
  tokenHash: doc.tokenHash,
  rotatedAt: doc.rotatedAt ?? null,
  revokedAt: doc.revokedAt ?? null,
  expiresAt: doc.expiresAt,
  familyExpiresAt: doc.familyExpiresAt,
});

const requireObjectId = (id: Id): ObjectId => {
  const objectId = toObjectId(id);
  if (objectId === null) {
    throw new Error('Identificador interno no válido');
  }
  return objectId;
};

/** Operaciones de un solo documento o `updateMany` idempotentes (§4.5): sin transacciones. */
export class MongoRefreshTokenRepository implements RefreshTokenRepository {
  private readonly tokens: Collection<RefreshTokenDocument>;

  constructor(db: Db) {
    this.tokens = db.collection<RefreshTokenDocument>('refresh_tokens');
  }

  async insert(token: NewRefreshToken): Promise<RefreshToken> {
    const doc: RefreshTokenDocument = {
      _id: new ObjectId(),
      familyId: requireObjectId(token.familyId),
      userId: requireObjectId(token.userId),
      tokenHash: token.tokenHash,
      rotatedAt: null,
      revokedAt: null,
      expiresAt: token.expiresAt,
      familyExpiresAt: token.familyExpiresAt,
    };
    await this.tokens.insertOne(doc);
    return toRefreshToken(doc);
  }

  async findByHash(tokenHash: string): Promise<RefreshToken | null> {
    const doc = await this.tokens.findOne({ tokenHash });
    return doc === null ? null : toRefreshToken(doc);
  }

  async markRotated(tokenHash: string, now: Date): Promise<boolean> {
    // Filtro y cambio en una sola operación: de dos refresh simultáneos, solo uno rota.
    const result = await this.tokens.updateOne(
      { tokenHash, rotatedAt: null, revokedAt: null, expiresAt: { $gt: now } },
      { $set: { rotatedAt: now } },
    );
    return result.modifiedCount === 1;
  }

  async revokeFamily(familyId: Id, now: Date): Promise<void> {
    const objectId = toObjectId(familyId);
    if (objectId !== null) {
      await this.tokens.updateMany({ familyId: objectId, revokedAt: null }, { $set: { revokedAt: now } });
    }
  }

  async revokeById(id: Id, now: Date): Promise<void> {
    const objectId = toObjectId(id);
    if (objectId !== null) {
      await this.tokens.updateOne({ _id: objectId, revokedAt: null }, { $set: { revokedAt: now } });
    }
  }

  async isFamilyRevoked(familyId: Id): Promise<boolean> {
    const objectId = toObjectId(familyId);
    if (objectId === null) {
      return true;
    }
    const revoked = await this.tokens.findOne(
      { familyId: objectId, revokedAt: { $ne: null } },
      { projection: { _id: 1 } },
    );
    return revoked !== null;
  }

  async findCurrentInFamily(familyId: Id, now: Date): Promise<RefreshToken | null> {
    const objectId = toObjectId(familyId);
    if (objectId === null) {
      return null;
    }
    const doc = await this.tokens.findOne({ familyId: objectId, revokedAt: null, expiresAt: { $gt: now } });
    return doc === null ? null : toRefreshToken(doc);
  }

  async revokeAllForUser(userId: Id, now: Date, exceptFamilyId?: Id): Promise<void> {
    const objectId = toObjectId(userId);
    if (objectId === null) {
      return;
    }
    const except = exceptFamilyId === undefined ? null : toObjectId(exceptFamilyId);
    await this.tokens.updateMany(
      { userId: objectId, revokedAt: null, ...(except === null ? {} : { familyId: { $ne: except } }) },
      { $set: { revokedAt: now } },
    );
  }
}
