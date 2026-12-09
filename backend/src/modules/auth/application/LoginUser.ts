import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';

import { InvalidCredentialsError, LoginThrottledError } from '#src/modules/auth/domain/errors.js';
import type { LoginThrottle, PasswordHasher, UserRepository } from '#src/modules/auth/domain/ports.js';
import { isActive, normalizeEmail, toUserView, type UserView } from '#src/modules/auth/domain/User.js';
import type { SessionIssuer, StartedSession } from '#src/modules/auth/application/SessionIssuer.js';

export interface LoginInput {
  email: string;
  password: string;
  audit: AuditContext;
}

export interface LoginResult {
  user: UserView;
  session: StartedSession;
}

export interface LoginUserDependencies {
  users: UserRepository;
  hasher: PasswordHasher;
  throttle: LoginThrottle;
  sessions: SessionIssuer;
  events: SecurityEventLogger;
  clock: Clock;
}

/**
 * Login (plan-backend F3, tarea 9). El límite por IP y el CSRF van antes, en la ruta; aquí:
 * retardo por cuenta → hash real o ficticio → resultado. Usuario inexistente, bloqueado o
 * anonimizado responden igual que una contraseña errónea y también ejecutan Argon2 (REQ-A08).
 */
export class LoginUser {
  constructor(private readonly deps: LoginUserDependencies) {}

  async execute(input: LoginInput): Promise<LoginResult> {
    const email = normalizeEmail(input.email);
    const now = this.deps.clock.now();

    // Durante el retardo: 429 sin calcular el hash, exista o no la cuenta (D-28).
    const retryAfter = await this.deps.throttle.retryAfterSeconds(email, now);
    if (retryAfter !== null) {
      this.deps.events.log({
        event: 'abuse.rate_limited',
        userId: null,
        ...input.audit,
        result: 'failure',
        details: { limiter: 'login-account' },
      });
      throw new LoginThrottledError(retryAfter);
    }

    const user = await this.deps.users.findByEmail(email);
    const passwordHash = user !== null && isActive(user) ? user.passwordHash : null;
    const valid = await this.deps.hasher.verify(input.password, passwordHash);

    if (user === null || passwordHash === null || !valid) {
      await this.deps.throttle.recordFailure(email, now);
      this.deps.events.log({
        event: 'auth.login.failed',
        userId: user?.id ?? null,
        ...input.audit,
        result: 'failure',
        details: { reason: 'invalid_credentials' },
      });
      throw new InvalidCredentialsError();
    }

    await this.deps.throttle.reset(email);
    if (this.deps.hasher.needsRehash(passwordHash)) {
      await this.deps.users.updatePasswordHash(user.id, await this.deps.hasher.hash(input.password), now);
    }
    const session = await this.deps.sessions.start(user.id);
    this.deps.events.log({ event: 'auth.login.succeeded', userId: user.id, ...input.audit, result: 'success' });
    return { user: toUserView(user), session };
  }
}
