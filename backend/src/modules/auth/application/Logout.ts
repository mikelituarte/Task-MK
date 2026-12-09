import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';

import type { RefreshTokenRepository } from '#src/modules/auth/domain/ports.js';

export interface LogoutInput {
  /** Familia identificada por la cookie de refresh o por el `sid` del access token; `null` sin sesión. */
  session: { familyId: Id; userId: Id } | null;
  audit: AuditContext;
}

export interface LogoutDependencies {
  refreshTokens: RefreshTokenRepository;
  events: SecurityEventLogger;
  clock: Clock;
}

/** Logout idempotente (plan-backend F3, tarea 12): revoca la familia, si la hay. Las cookies las limpia la ruta. */
export class Logout {
  constructor(private readonly deps: LogoutDependencies) {}

  async execute(input: LogoutInput): Promise<void> {
    if (input.session === null) {
      return;
    }
    await this.deps.refreshTokens.revokeFamily(input.session.familyId, this.deps.clock.now());
    this.deps.events.log({ event: 'auth.logout', userId: input.session.userId, ...input.audit, result: 'success' });
  }
}
