import type { Id } from '#src/shared/domain/types.js';

/**
 * Token de cuenta de un solo uso (plan-backend §4.2; D-38): alta (`invite`) o recuperación
 * (`password_reset`). 256 bits en base64url, guardado solo como SHA-256. El email lo fija
 * el administrador al crearlo y es el único origen del email de la cuenta.
 */
export type AccountTokenType = 'invite' | 'password_reset';

export const ACCOUNT_TOKEN_TTL_SECONDS: Readonly<Record<AccountTokenType, number>> = {
  invite: 7 * 86_400,
  password_reset: 3600,
};

export interface AccountToken {
  id: Id;
  tokenHash: string;
  type: AccountTokenType;
  email: string;
  expiresAt: Date;
  usedAt: Date | null;
}

export type NewAccountToken = Omit<AccountToken, 'id' | 'usedAt'>;
