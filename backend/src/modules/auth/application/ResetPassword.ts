import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';

import { AccountTokenInvalidError } from '#src/modules/auth/domain/errors.js';
import type { PasswordPolicy } from '#src/modules/auth/domain/PasswordPolicy.js';
import type {
  AccountTokenRepository,
  OpaqueTokenGenerator,
  PasswordHasher,
  RefreshTokenRepository,
  UserRepository,
} from '#src/modules/auth/domain/ports.js';

export interface ResetPasswordInput {
  token: string;
  password: string;
  audit: AuditContext;
}

export interface ResetPasswordDependencies {
  users: UserRepository;
  accountTokens: AccountTokenRepository;
  opaqueTokens: OpaqueTokenGenerator;
  refreshTokens: RefreshTokenRepository;
  policy: PasswordPolicy;
  hasher: PasswordHasher;
  events: SecurityEventLogger;
  clock: Clock;
}

/**
 * Recuperación de contraseña (plan-backend F4, tarea 4; §4.5): consumir el token → cambiar el
 * hash → revocar todas las familias. No crea sesión (D-27). Si falla la revocación, la
 * contraseña ya está cambiada y el evento registrado: se responde 500 y el usuario puede
 * cerrar todas las sesiones desde la app (D-07).
 */
export class ResetPassword {
  constructor(private readonly deps: ResetPasswordDependencies) {}

  async execute(input: ResetPasswordInput): Promise<void> {
    const now = this.deps.clock.now();
    const tokenHash = this.deps.opaqueTokens.hashOf(input.token);
    const reset = await this.deps.accountTokens.findUsable(tokenHash, 'password_reset', now);
    if (reset === null) {
      throw new AccountTokenInvalidError();
    }
    const user = await this.deps.users.findByEmail(reset.email);
    if (user === null || user.anonymizedAt !== null) {
      throw new AccountTokenInvalidError();
    }
    this.deps.policy.check(input.password, { email: user.email, name: user.name });
    const passwordHash = await this.deps.hasher.hash(input.password);
    if (!(await this.deps.accountTokens.consume(tokenHash, 'password_reset', now))) {
      throw new AccountTokenInvalidError();
    }
    await this.deps.users.updatePasswordHash(user.id, passwordHash, now);
    this.deps.events.log({ event: 'auth.password.reset', userId: user.id, ...input.audit, result: 'success' });
    await this.deps.refreshTokens.revokeAllForUser(user.id, now);
  }
}
