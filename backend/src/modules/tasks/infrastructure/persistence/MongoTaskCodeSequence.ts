import type { Collection, Db, ObjectId } from 'mongodb';

import type { Id } from '#src/shared/domain/types.js';
import { isDuplicateKeyError, toObjectId } from '#src/shared/infrastructure/database/objectId.js';

import type { TaskCodeSequence } from '#src/modules/tasks/domain/ports.js';

/** Documento de `counters`: `_id` es el `projectId` (§4.2). Sobrevive a la purga de tareas. */
interface CounterDocument {
  _id: ObjectId;
  seq: number;
}

/**
 * Secuencia del `code` (plan-backend §4.5, «Crear tarea»): `findOneAndUpdate` con `$inc` y
 * `upsert`. Dos `upsert` simultáneos sobre un proyecto sin contador pueden chocar en el `_id`;
 * esa colisión se reintenta una vez, y el reintento ya encuentra el documento. Admite huecos.
 */
export class MongoTaskCodeSequence implements TaskCodeSequence {
  private readonly counters: Collection<CounterDocument>;

  constructor(db: Db) {
    this.counters = db.collection<CounterDocument>('counters');
  }

  async next(projectId: Id): Promise<number> {
    const _id = toObjectId(projectId);
    if (_id === null) {
      throw new Error('MongoTaskCodeSequence: projectId con formato no válido');
    }
    try {
      return await this.increment(_id);
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
      return this.increment(_id);
    }
  }

  private async increment(_id: ObjectId): Promise<number> {
    const doc = await this.counters.findOneAndUpdate(
      { _id },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
    if (doc === null) {
      throw new Error('MongoTaskCodeSequence: el contador no devolvió documento');
    }
    return doc.seq;
  }
}
