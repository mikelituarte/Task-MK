import type { Clock } from '#src/shared/application/Clock.js';
import type { IdGenerator } from '#src/shared/application/IdGenerator.js';
import type { CsrfTokenService } from '#src/shared/application/SessionTokens.js';
import type { Id } from '#src/shared/domain/types.js';

import { refreshExpiry, type RefreshToken } from '#src/modules/auth/domain/RefreshToken.js';
import type { OpaqueTokenGenerator, RefreshTokenRepository, TokenService } from '#src/modules/auth/domain/ports.js';

/** Duraciones de la sesión, de la configuración (plan-backend §8.11). */
export interface SessionSettings {
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
  familyTtlSeconds: number;
  graceSeconds: number;
}

/** Un token anónimo vale 2 horas (plan-backend §8.4). */
export const ANONYMOUS_CSRF_TTL_SECONDS = 7200;

/** Valor de una cookie y su `Max-Age`. El valor nunca se registra. */
export interface IssuedCookie {
  value: string;
  maxAgeSeconds: number;
}

export interface IssuedSession {
  userId: Id;
  familyId: Id;
  access: IssuedCookie;
  refresh: IssuedCookie;
}

/** Sesión nueva (login, register): además, el token CSRF vinculado a la familia. */
export interface StartedSession extends IssuedSession {
  csrf: IssuedCookie;
}

export interface SessionFamily {
  familyId: Id;
  userId: Id;
  familyExpiresAt: Date;
}

export const secondsUntil = (date: Date, now: Date): number =>
  Math.max(0, Math.floor((date.getTime() - now.getTime()) / 1000));

export interface SessionIssuerDependencies {
  refreshTokens: RefreshTokenRepository;
  opaqueTokens: OpaqueTokenGenerator;
  tokens: TokenService;
  csrf: CsrfTokenService;
  ids: IdGenerator;
  clock: Clock;
  settings: SessionSettings;
}

/** Emite los tokens de una sesión: familia nueva, sucesor de refresh y access token. */
export class SessionIssuer {
  constructor(private readonly deps: SessionIssuerDependencies) {}

  /** Crea una familia nueva (D-46) con sus tres cookies. */
  async start(userId: Id): Promise<StartedSession> {
    const now = this.deps.clock.now();
    const family: SessionFamily = {
      familyId: this.deps.ids.generate(),
      userId,
      familyExpiresAt: new Date(now.getTime() + this.deps.settings.familyTtlSeconds * 1000),
    };
    const refresh = await this.issueRefresh(family, now);
    return {
      ...(await this.withAccess(family, refresh.cookie)),
      csrf: {
        value: this.deps.csrf.issue(family.familyId, family.familyExpiresAt),
        maxAgeSeconds: secondsUntil(family.familyExpiresAt, now),
      },
    };
  }

  /** Inserta un refresh nuevo de la familia, que hereda `familyExpiresAt`. */
  async issueRefresh(family: SessionFamily, now: Date): Promise<{ record: RefreshToken; cookie: IssuedCookie }> {
    const opaque = this.deps.opaqueTokens.generate();
    const expiresAt = refreshExpiry(now, this.deps.settings.refreshTtlSeconds, family.familyExpiresAt);
    const record = await this.deps.refreshTokens.insert({
      familyId: family.familyId,
      userId: family.userId,
      tokenHash: opaque.hash,
      expiresAt,
      familyExpiresAt: family.familyExpiresAt,
    });
    return { record, cookie: { value: opaque.value, maxAgeSeconds: secondsUntil(expiresAt, now) } };
  }

  /** Firma el access token de la familia (`sid` = `familyId`). */
  async withAccess(family: SessionFamily, refresh: IssuedCookie): Promise<IssuedSession> {
    const access = await this.deps.tokens.sign({ userId: family.userId, sessionId: family.familyId });
    return {
      userId: family.userId,
      familyId: family.familyId,
      access: { value: access.token, maxAgeSeconds: this.deps.settings.accessTtlSeconds },
      refresh,
    };
  }
}
