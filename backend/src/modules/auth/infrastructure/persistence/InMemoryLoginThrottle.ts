import { LOGIN_ATTEMPTS_TTL_SECONDS, loginDelaySeconds } from '#src/modules/auth/domain/loginDelay.js';
import type { LoginThrottle } from '#src/modules/auth/domain/ports.js';

interface Attempts {
  failures: number;
  nextAttemptAt: Date | null;
  expiresAt: Date;
}

/** Fake de `LoginThrottle` con la misma escala que el adaptador Mongo. */
export class InMemoryLoginThrottle implements LoginThrottle {
  readonly attempts = new Map<string, Attempts>();

  retryAfterSeconds(email: string, now: Date): Promise<number | null> {
    const entry = this.current(email, now);
    const next = entry?.nextAttemptAt ?? null;
    if (next === null || next.getTime() <= now.getTime()) {
      return Promise.resolve(null);
    }
    return Promise.resolve(Math.ceil((next.getTime() - now.getTime()) / 1000));
  }

  recordFailure(email: string, now: Date): Promise<void> {
    const failures = (this.current(email, now)?.failures ?? 0) + 1;
    const delay = loginDelaySeconds(failures);
    this.attempts.set(email, {
      failures,
      nextAttemptAt: delay > 0 ? new Date(now.getTime() + delay * 1000) : null,
      expiresAt: new Date(now.getTime() + LOGIN_ATTEMPTS_TTL_SECONDS * 1000),
    });
    return Promise.resolve();
  }

  reset(email: string): Promise<void> {
    this.attempts.delete(email);
    return Promise.resolve();
  }

  private current(email: string, now: Date): Attempts | undefined {
    const entry = this.attempts.get(email);
    return entry !== undefined && entry.expiresAt.getTime() > now.getTime() ? entry : undefined;
  }
}
