import type { Id } from '#src/shared/domain/types.js';

/**
 * Refresh token opaco de 256 bits, guardado solo como SHA-256 (plan-backend §4.2).
 * Cada login crea una familia; cada refresh rota el token dentro de ella.
 */
export interface RefreshToken {
  id: Id;
  familyId: Id;
  userId: Id;
  tokenHash: string;
  rotatedAt: Date | null;
  revokedAt: Date | null;
  /** Mínimo entre ahora + `REFRESH_TTL` y `familyExpiresAt`. */
  expiresAt: Date;
  /** Caducidad absoluta de la familia (`REFRESH_FAMILY_TTL`), heredada por cada sucesor. */
  familyExpiresAt: Date;
}

export type NewRefreshToken = Omit<RefreshToken, 'id' | 'rotatedAt' | 'revokedAt'>;

/** Vigente: ni revocado ni caducado. Un token rotado sigue vigente (la gracia la decide el refresh). */
export const isCurrent = (token: RefreshToken, now: Date): boolean =>
  token.revokedAt === null && token.expiresAt.getTime() > now.getTime();

/** Rotado hace `graceSeconds` o menos (D-23). */
export const isWithinGrace = (token: RefreshToken, now: Date, graceSeconds: number): boolean =>
  token.rotatedAt !== null && now.getTime() - token.rotatedAt.getTime() <= graceSeconds * 1000;

/** Caducidad de un token nuevo de la familia: nunca más allá de `familyExpiresAt`. */
export const refreshExpiry = (now: Date, refreshTtlSeconds: number, familyExpiresAt: Date): Date =>
  new Date(Math.min(now.getTime() + refreshTtlSeconds * 1000, familyExpiresAt.getTime()));
