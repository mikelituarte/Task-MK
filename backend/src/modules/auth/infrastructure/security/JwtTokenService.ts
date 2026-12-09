import { randomUUID } from 'node:crypto';

import { errors, jwtVerify, SignJWT, type JWTPayload } from 'jose';

import type { AccessTokenClaims, SignedAccessToken, TokenService } from '#src/modules/auth/domain/ports.js';
import type { Clock } from '#src/shared/application/Clock.js';

/**
 * Access token JWT HS256 con `jose` (plan-backend F3, tarea 3; SEC-032). La verificación fija
 * algoritmo, `iss`, `aud` y claims obligatorios, y toma la hora del `Clock` (REQ-A09).
 */
export const JWT_ISSUER = 'task-mk';
export const JWT_AUDIENCE = 'task-mk-api';
const ALGORITHM = 'HS256';
const REQUIRED_CLAIMS = ['sub', 'sid', 'iat', 'exp', 'jti'];
const OBJECT_ID = /^[0-9a-f]{24}$/;

export class JwtTokenService implements TokenService {
  private readonly key: Uint8Array;

  constructor(
    secret: string,
    private readonly ttlSeconds: number,
    private readonly clock: Clock,
  ) {
    this.key = new TextEncoder().encode(secret);
  }

  async sign(claims: AccessTokenClaims): Promise<SignedAccessToken> {
    const issuedAt = Math.floor(this.clock.now().getTime() / 1000);
    const expiresAt = issuedAt + this.ttlSeconds;
    const token = await new SignJWT({ sid: claims.sessionId })
      .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
      .setSubject(claims.userId)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAt)
      .setJti(randomUUID())
      .sign(this.key);
    return { token, expiresAt: new Date(expiresAt * 1000) };
  }

  async verify(token: string): Promise<AccessTokenClaims | null> {
    try {
      return claimsOf(await this.verifyAt(token, this.clock.now()));
    } catch {
      return null;
    }
  }

  async verifyIgnoringExpiry(token: string): Promise<AccessTokenClaims | null> {
    try {
      return claimsOf(await this.verifyAt(token, this.clock.now()));
    } catch (error) {
      // `jose` solo informa de la caducidad tras comprobar la firma. Se repite la verificación
      // completa en el último segundo de validez del token: firma, iss, aud y claims.
      if (!(error instanceof errors.JWTExpired) || typeof error.payload.exp !== 'number') {
        return null;
      }
      try {
        return claimsOf(await this.verifyAt(token, new Date((error.payload.exp - 1) * 1000)));
      } catch {
        return null;
      }
    }
  }

  private async verifyAt(token: string, currentDate: Date): Promise<JWTPayload> {
    const { payload } = await jwtVerify(token, this.key, {
      algorithms: [ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      requiredClaims: REQUIRED_CLAIMS,
      currentDate,
    });
    return payload;
  }
}

const claimsOf = (payload: JWTPayload): AccessTokenClaims | null => {
  const { sub, sid } = payload;
  if (typeof sub !== 'string' || typeof sid !== 'string' || !OBJECT_ID.test(sub) || !OBJECT_ID.test(sid)) {
    return null;
  }
  return { userId: sub, sessionId: sid };
};
