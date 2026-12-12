import type { AccountToken, AccountTokenType, NewAccountToken } from '#src/modules/auth/domain/AccountToken.js';
import type { AccountTokenRepository } from '#src/modules/auth/domain/ports.js';

/** Fake de `AccountTokenRepository` para tests unitarios. */
export class InMemoryAccountTokenRepository implements AccountTokenRepository {
  readonly tokens: AccountToken[] = [];

  insert(token: NewAccountToken): Promise<void> {
    this.tokens.push({ ...token, id: String(this.tokens.length + 1).padStart(24, 'c'), usedAt: null });
    return Promise.resolve();
  }

  findUsable(tokenHash: string, type: AccountTokenType, now: Date): Promise<AccountToken | null> {
    const token = this.usable(tokenHash, type, now);
    return Promise.resolve(token === undefined ? null : { ...token });
  }

  consume(tokenHash: string, type: AccountTokenType, now: Date): Promise<boolean> {
    const token = this.usable(tokenHash, type, now);
    if (token !== undefined) {
      token.usedAt = now;
    }
    return Promise.resolve(token !== undefined);
  }

  private usable(tokenHash: string, type: AccountTokenType, now: Date): AccountToken | undefined {
    return this.tokens.find(
      (token) =>
        token.tokenHash === tokenHash &&
        token.type === type &&
        token.usedAt === null &&
        token.expiresAt.getTime() > now.getTime(),
    );
  }
}
