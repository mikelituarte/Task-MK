import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';

import { UnauthenticatedError } from '#src/modules/auth/domain/errors.js';
import type { OpaqueTokenGenerator, RefreshTokenRepository, UserRepository } from '#src/modules/auth/domain/ports.js';
import { isCurrent, isWithinGrace } from '#src/modules/auth/domain/RefreshToken.js';
import { isActive } from '#src/modules/auth/domain/User.js';
import type { IssuedSession, SessionIssuer, SessionSettings } from '#src/modules/auth/application/SessionIssuer.js';

export interface RefreshInput {
  /** Valor de la cookie de refresh. */
  refreshToken: string;
  audit: AuditContext;
}

export interface RefreshSessionDependencies {
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  opaqueTokens: OpaqueTokenGenerator;
  sessions: SessionIssuer;
  events: SecurityEventLogger;
  clock: Clock;
  settings: Pick<SessionSettings, 'graceSeconds'>;
}

/**
 * Refresh (plan-backend F3, tarea 11; §4.5). La ruta ya ha comprobado que la cookie es vigente
 * (paso 1) y el CSRF contra su familia (paso 2). Aquí:
 * 3. cuenta bloqueada o anonimizada → 401;
 * 4. consumir el token; si ya estaba rotado, dentro de la gracia se acepta (D-23) y fuera de
 *    ella se revoca la familia (REQ-A02);
 * 5. insertar el sucesor, comprobar que la familia no se ha revocado entretanto (D-35) y
 *    firmar el access token. El token CSRF no cambia.
 */
export class RefreshSession {
  constructor(private readonly deps: RefreshSessionDependencies) {}

  async execute(input: RefreshInput): Promise<IssuedSession> {
    const now = this.deps.clock.now();
    const tokenHash = this.deps.opaqueTokens.hashOf(input.refreshToken);
    const token = await this.deps.refreshTokens.findByHash(tokenHash);
    if (token === null || !isCurrent(token, now)) {
      throw new UnauthenticatedError();
    }

    const user = await this.deps.users.findById(token.userId);
    if (user === null || !isActive(user)) {
      throw new UnauthenticatedError();
    }

    if (!(await this.deps.refreshTokens.markRotated(tokenHash, now))) {
      const latest = await this.deps.refreshTokens.findByHash(tokenHash);
      if (latest === null || !isCurrent(latest, now)) {
        throw new UnauthenticatedError();
      }
      if (!isWithinGrace(latest, now, this.deps.settings.graceSeconds)) {
        await this.deps.refreshTokens.revokeFamily(token.familyId, now);
        this.deps.events.log({
          event: 'session.refresh.reused',
          userId: token.userId,
          ...input.audit,
          result: 'failure',
        });
        this.deps.events.log({
          event: 'session.family.revoked',
          userId: token.userId,
          ...input.audit,
          result: 'success',
          details: { reason: 'refresh_reused' },
        });
        throw new UnauthenticatedError();
      }
    }

    const family = { familyId: token.familyId, userId: token.userId, familyExpiresAt: token.familyExpiresAt };
    const successor = await this.deps.sessions.issueRefresh(family, now);
    // D-35: un logout o una revocación concurrente no debe dejar vivo el sucesor.
    if (await this.deps.refreshTokens.isFamilyRevoked(token.familyId)) {
      await this.deps.refreshTokens.revokeById(successor.record.id, now);
      throw new UnauthenticatedError();
    }
    return this.deps.sessions.withAccess(family, successor.cookie);
  }
}
