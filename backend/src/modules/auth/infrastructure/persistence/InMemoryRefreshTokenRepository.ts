import type { RefreshTokenRepository } from '#src/modules/auth/domain/ports.js';
import type { NewRefreshToken, RefreshToken } from '#src/modules/auth/domain/RefreshToken.js';
import type { Id } from '#src/shared/domain/types.js';

/** Fake de `RefreshTokenRepository` para tests unitarios (plan-backend §7). */
export class InMemoryRefreshTokenRepository implements RefreshTokenRepository {
  readonly tokens: RefreshToken[] = [];
  private sequence = 0;

  insert(token: NewRefreshToken): Promise<RefreshToken> {
    this.sequence += 1;
    const record: RefreshToken = {
      ...token,
      id: this.sequence.toString(16).padStart(24, '0'),
      rotatedAt: null,
      revokedAt: null,
    };
    this.tokens.push(record);
    return Promise.resolve({ ...record });
  }

  findByHash(tokenHash: string): Promise<RefreshToken | null> {
    const token = this.tokens.find((candidate) => candidate.tokenHash === tokenHash);
    return Promise.resolve(token === undefined ? null : { ...token });
  }

  markRotated(tokenHash: string, now: Date): Promise<boolean> {
    const token = this.tokens.find(
      (candidate) =>
        candidate.tokenHash === tokenHash &&
        candidate.rotatedAt === null &&
        candidate.revokedAt === null &&
        candidate.expiresAt.getTime() > now.getTime(),
    );
    if (token !== undefined) {
      token.rotatedAt = now;
    }
    return Promise.resolve(token !== undefined);
  }

  revokeFamily(familyId: Id, now: Date): Promise<void> {
    for (const token of this.tokens) {
      if (token.familyId === familyId && token.revokedAt === null) {
        token.revokedAt = now;
      }
    }
    return Promise.resolve();
  }

  revokeById(id: Id, now: Date): Promise<void> {
    const token = this.tokens.find((candidate) => candidate.id === id);
    if (token !== undefined && token.revokedAt === null) {
      token.revokedAt = now;
    }
    return Promise.resolve();
  }

  isFamilyRevoked(familyId: Id): Promise<boolean> {
    return Promise.resolve(this.tokens.some((token) => token.familyId === familyId && token.revokedAt !== null));
  }

  findCurrentInFamily(familyId: Id, now: Date): Promise<RefreshToken | null> {
    const token = this.tokens.find(
      (candidate) =>
        candidate.familyId === familyId &&
        candidate.revokedAt === null &&
        candidate.expiresAt.getTime() > now.getTime(),
    );
    return Promise.resolve(token === undefined ? null : { ...token });
  }

  revokeAllForUser(userId: Id, now: Date, exceptFamilyId?: Id): Promise<void> {
    for (const token of this.tokens) {
      if (token.userId === userId && token.revokedAt === null && token.familyId !== exceptFamilyId) {
        token.revokedAt = now;
      }
    }
    return Promise.resolve();
  }
}
