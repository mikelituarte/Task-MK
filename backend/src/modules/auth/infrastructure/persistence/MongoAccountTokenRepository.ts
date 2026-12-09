import { ObjectId, type Collection, type Db } from 'mongodb';

import type { AccountToken, AccountTokenType, NewAccountToken } from '#src/modules/auth/domain/AccountToken.js';
import type { AccountTokenRepository } from '#src/modules/auth/domain/ports.js';

/** Documento de `account_tokens` (plan-backend §4.2). El token en claro nunca se guarda (D-38). */
export interface AccountTokenDocument {
  _id: ObjectId;
  tokenHash: string;
  type: AccountTokenType;
  email: string;
  expiresAt: Date;
  usedAt: Date | null;
}

const toAccountToken = (doc: AccountTokenDocument): AccountToken => ({
  id: doc._id.toHexString(),
  tokenHash: doc.tokenHash,
  type: doc.type,
  email: doc.email,
  expiresAt: doc.expiresAt,
  usedAt: doc.usedAt ?? null,
});

export class MongoAccountTokenRepository implements AccountTokenRepository {
  private readonly tokens: Collection<AccountTokenDocument>;

  constructor(db: Db) {
    this.tokens = db.collection<AccountTokenDocument>('account_tokens');
  }

  async insert(token: NewAccountToken): Promise<void> {
    await this.tokens.insertOne({ _id: new ObjectId(), ...token, usedAt: null });
  }

  async findUsable(tokenHash: string, type: AccountTokenType, now: Date): Promise<AccountToken | null> {
    // El monitor TTL actúa con retraso: la caducidad se filtra siempre en la consulta (§4.1).
    const doc = await this.tokens.findOne({ tokenHash, type, usedAt: null, expiresAt: { $gt: now } });
    return doc === null ? null : toAccountToken(doc);
  }

  async consume(tokenHash: string, type: AccountTokenType, now: Date): Promise<boolean> {
    const doc = await this.tokens.findOneAndUpdate(
      { tokenHash, type, usedAt: null, expiresAt: { $gt: now } },
      { $set: { usedAt: now } },
    );
    return doc !== null;
  }
}
