import { createHmac } from 'node:crypto';

import type { Collection, Db, ObjectId } from 'mongodb';

import { LOGIN_ATTEMPTS_TTL_SECONDS, loginDelaySeconds } from '#src/modules/auth/domain/loginDelay.js';
import type { LoginThrottle } from '#src/modules/auth/domain/ports.js';

import { isDuplicateKeyError } from '#src/modules/auth/infrastructure/persistence/objectId.js';

/**
 * Retardo por cuenta en `login_attempts` (plan-backend F3, tarea 10; §4.5). La clave es
 * `HMAC(LOGIN_THROTTLE_SECRET, email normalizado)`: la colección no guarda emails. Rotar el
 * secreto reinicia los contadores (riesgo aceptado, §9.3).
 */
export interface LoginAttemptDocument {
  _id: ObjectId;
  key: string;
  failures: number;
  nextAttemptAt: Date | null;
  expiresAt: Date;
}

export class MongoLoginThrottle implements LoginThrottle {
  private readonly attempts: Collection<LoginAttemptDocument>;

  constructor(
    db: Db,
    private readonly secret: string,
  ) {
    this.attempts = db.collection<LoginAttemptDocument>('login_attempts');
  }

  async retryAfterSeconds(email: string, now: Date): Promise<number | null> {
    // El monitor TTL actúa con retraso: se filtra también por caducidad (§4.1).
    const doc = await this.attempts.findOne({ key: this.keyOf(email), expiresAt: { $gt: now } });
    const next = doc?.nextAttemptAt ?? null;
    if (next === null || next.getTime() <= now.getTime()) {
      return null;
    }
    return Math.ceil((next.getTime() - now.getTime()) / 1000);
  }

  async recordFailure(email: string, now: Date): Promise<void> {
    const key = this.keyOf(email);
    try {
      await this.increment(key, now);
    } catch (error) {
      // Dos primeros fallos simultáneos: el upsert perdedor choca con el índice único. Se reintenta una vez.
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
      await this.increment(key, now);
    }
  }

  async reset(email: string): Promise<void> {
    await this.attempts.deleteOne({ key: this.keyOf(email) });
  }

  private async increment(key: string, now: Date): Promise<void> {
    // Un registro caducado que el TTL aún no ha borrado no cuenta: los fallos empiezan de cero.
    await this.attempts.deleteOne({ key, expiresAt: { $lte: now } });
    const doc = await this.attempts.findOneAndUpdate(
      { key },
      {
        $inc: { failures: 1 },
        $set: { expiresAt: new Date(now.getTime() + LOGIN_ATTEMPTS_TTL_SECONDS * 1000) },
        $setOnInsert: { nextAttemptAt: null },
      },
      { upsert: true, returnDocument: 'after' },
    );
    const delay = loginDelaySeconds(doc?.failures ?? 0);
    if (delay > 0) {
      await this.attempts.updateOne({ key }, { $set: { nextAttemptAt: new Date(now.getTime() + delay * 1000) } });
    }
  }

  private keyOf(email: string): string {
    return createHmac('sha256', this.secret).update(email, 'utf8').digest('hex');
  }
}
