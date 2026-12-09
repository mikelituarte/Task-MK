import type { Id } from '#src/shared/domain/types.js';

import type { NewRefreshToken, RefreshToken } from '#src/modules/auth/domain/RefreshToken.js';
import type { User } from '#src/modules/auth/domain/User.js';

/** Puertos del módulo `auth` (plan-backend F3, tarea 1). Los implementa `infrastructure`. */

export interface UserRepository {
  /** Por email normalizado. */
  findByEmail(email: string): Promise<User | null>;
  /** El propio usuario de la sesión: en `auth` el actor es siempre el dueño de la cuenta. */
  findById(id: Id): Promise<User | null>;
  updatePasswordHash(id: Id, passwordHash: string, now: Date): Promise<void>;
}

export interface RefreshTokenRepository {
  insert(token: NewRefreshToken): Promise<RefreshToken>;
  findByHash(tokenHash: string): Promise<RefreshToken | null>;
  /**
   * Marca el token como rotado si sigue sin rotar, sin revocar y sin caducar
   * (`findOneAndUpdate` condicional, §4.5). `true` si esta llamada lo ha rotado.
   */
  markRotated(tokenHash: string, now: Date): Promise<boolean>;
  /** Revoca los tokens aún no revocados de la familia. Idempotente. */
  revokeFamily(familyId: Id, now: Date): Promise<void>;
  revokeById(id: Id, now: Date): Promise<void>;
  /** `true` si algún token de la familia está revocado (D-35). */
  isFamilyRevoked(familyId: Id): Promise<boolean>;
  /** Un token vigente de la familia, o `null` si no queda ninguno. */
  findCurrentInFamily(familyId: Id, now: Date): Promise<RefreshToken | null>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  /**
   * Verifica la contraseña. Con `passwordHash = null` (usuario inexistente o anonimizado)
   * la verifica contra un hash ficticio, de modo que siempre se ejecuta Argon2 (REQ-A08).
   */
  verify(password: string, passwordHash: string | null): Promise<boolean>;
  /** `true` si el hash se creó con parámetros distintos de los actuales. */
  needsRehash(passwordHash: string): boolean;
}

export interface AccessTokenClaims {
  userId: Id;
  /** `sid`: el `familyId` de la sesión. */
  sessionId: Id;
}

export interface SignedAccessToken {
  token: string;
  expiresAt: Date;
}

export interface TokenService {
  sign(claims: AccessTokenClaims): Promise<SignedAccessToken>;
  verify(token: string): Promise<AccessTokenClaims | null>;
  /** Claims de un token con firma válida aunque haya caducado. Solo para logout. */
  verifyIgnoringExpiry(token: string): Promise<AccessTokenClaims | null>;
}

export interface LoginThrottle {
  /** Segundos que faltan del retardo en curso para el email, o `null` si no hay retardo. */
  retryAfterSeconds(email: string, now: Date): Promise<number | null>;
  recordFailure(email: string, now: Date): Promise<void>;
  /** Un login correcto borra el registro. */
  reset(email: string): Promise<void>;
}

export interface OpaqueToken {
  /** Valor en claro: solo viaja al cliente, nunca se guarda ni se registra. */
  value: string;
  /** SHA-256 del valor: lo único que se guarda. */
  hash: string;
}

export interface OpaqueTokenGenerator {
  /** 256 bits aleatorios en base64url y su hash. */
  generate(): OpaqueToken;
  hashOf(value: string): string;
}
