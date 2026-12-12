import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';

import type { RefreshTokenRepository } from '#src/modules/auth/domain/ports.js';

/** Cierra todas las sesiones, incluida la actual (plan-backend F4, tarea 6; D-30). Las cookies las limpia la ruta. */
export class RevokeAllSessions {
  constructor(
    private readonly deps: { refreshTokens: RefreshTokenRepository; events: SecurityEventLogger; clock: Clock },
  ) {}

  async execute(input: { userId: Id; audit: AuditContext }): Promise<void> {
    await this.deps.refreshTokens.revokeAllForUser(input.userId, this.deps.clock.now());
    this.deps.events.log({
      event: 'session.family.revoked',
      userId: input.userId,
      ...input.audit,
      result: 'success',
      details: { reason: 'revoke_all' },
    });
  }
}
