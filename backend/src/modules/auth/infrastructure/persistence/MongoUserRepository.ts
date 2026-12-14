import { ObjectId, type Collection, type Db } from 'mongodb';

import type { UserRepository } from '#src/modules/auth/domain/ports.js';
import { EmailAlreadyRegisteredError } from '#src/modules/auth/domain/errors.js';
import type { NewUser, User } from '#src/modules/auth/domain/User.js';
import type { Id } from '#src/shared/domain/types.js';

import { isDuplicateKeyError, toObjectId } from '#src/shared/infrastructure/database/objectId.js';

/** Documento de `users` (plan-backend §4.2). */
export interface UserDocument {
  _id: ObjectId;
  email: string;
  name: string;
  passwordHash: string | null;
  disabledAt: Date | null;
  anonymizedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Ignora campos desconocidos y escribe siempre con `$set` (expand/contract, §4.1). */
export const toUser = (doc: UserDocument): User => ({
  id: doc._id.toHexString(),
  email: doc.email,
  name: doc.name,
  passwordHash: doc.passwordHash ?? null,
  disabledAt: doc.disabledAt ?? null,
  anonymizedAt: doc.anonymizedAt ?? null,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

export class MongoUserRepository implements UserRepository {
  private readonly users: Collection<UserDocument>;

  constructor(db: Db) {
    this.users = db.collection<UserDocument>('users');
  }

  async findByEmail(email: string): Promise<User | null> {
    const doc = await this.users.findOne({ email });
    return doc === null ? null : toUser(doc);
  }

  async findById(id: Id): Promise<User | null> {
    const _id = toObjectId(id);
    if (_id === null) {
      return null;
    }
    const doc = await this.users.findOne({ _id });
    return doc === null ? null : toUser(doc);
  }

  async findManyByIds(ids: readonly Id[]): Promise<User[]> {
    const objectIds = ids.flatMap((id) => {
      const _id = toObjectId(id);
      return _id === null ? [] : [_id];
    });
    if (objectIds.length === 0) {
      return [];
    }
    const docs = await this.users.find({ _id: { $in: objectIds } }).toArray();
    return docs.map(toUser);
  }

  async updatePasswordHash(id: Id, passwordHash: string, now: Date): Promise<void> {
    const _id = toObjectId(id);
    if (_id !== null) {
      await this.users.updateOne({ _id }, { $set: { passwordHash, updatedAt: now } });
    }
  }

  async create(user: NewUser): Promise<User> {
    const doc: UserDocument = {
      _id: new ObjectId(),
      email: user.email,
      name: user.name,
      passwordHash: user.passwordHash,
      disabledAt: null,
      anonymizedAt: null,
      createdAt: user.now,
      updatedAt: user.now,
    };
    try {
      await this.users.insertOne(doc);
    } catch (error) {
      // Índice único `users_email_unique`: otra alta con el mismo email ha ganado la carrera.
      if (isDuplicateKeyError(error)) {
        throw new EmailAlreadyRegisteredError();
      }
      throw error;
    }
    return toUser(doc);
  }

  async setDisabledAt(id: Id, disabledAt: Date | null, now: Date): Promise<void> {
    const _id = toObjectId(id);
    if (_id !== null) {
      await this.users.updateOne({ _id }, { $set: { disabledAt, updatedAt: now } });
    }
  }
}
