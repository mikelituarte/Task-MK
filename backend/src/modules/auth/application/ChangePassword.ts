import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';

import { InvalidCurrentPasswordError, UnauthenticatedError } from '#src/modules/auth/domain/errors.js';
import type { PasswordPolicy } from '#src/modules/auth/domain/PasswordPolicy.js';
import type { PasswordHasher, RefreshTokenRepository, UserRepository } from '#src/modules/auth/domain/ports.js';
import { isActive } from '#src/modules/auth/domain/User.js';

export interface ChangePasswordInput {
  userId: Id;
  /** Familia de la sesión actual: es la única que sigue viva (REQ-A05). */
  sessionId: Id;
  currentPassword: string;
  newPassword: string;
  audit: AuditContext;
}

export interface ChangePasswordDependencies {
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  policy: PasswordPolicy;
  hasher: PasswordHasher;
  events: SecurityEventLogger;
  clock: Clock;
}

/**
 * Cambio de contraseña (plan-backend F4, tarea 5; §4.5): política → contraseña actual (422 si es
 * errónea, D-16) → nuevo hash → revocar las demás familias. Si falla la revocación se responde
 * 500 y el usuario repite (D-07).
 */
export class ChangePassword {
  constructor(private readonly deps: ChangePasswordDependencies) {}

  async execute(input: ChangePasswordInput): Promise<void> {
    const user = await this.deps.users.findById(input.userId);
    if (user === null || !isActive(user) || user.passwordHash === null) {
      throw new UnauthenticatedError();
    }
    this.deps.policy.check(input.newPassword, { email: user.email, name: user.name });
    if (!(await this.deps.hasher.verify(input.currentPassword, user.passwordHash))) {
      throw new InvalidCurrentPasswordError();
    }
    const now = this.deps.clock.now();
    await this.deps.users.updatePasswordHash(user.id, await this.deps.hasher.hash(input.newPassword), now);
    this.deps.events.log({ event: 'auth.password.changed', userId: user.id, ...input.audit, result: 'success' });
    await this.deps.refreshTokens.revokeAllForUser(user.id, now, input.sessionId);
  }
}
