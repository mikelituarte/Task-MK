import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';

import type { SessionIssuer, StartedSession } from '#src/modules/auth/application/SessionIssuer.js';
import { AccountTokenInvalidError, EmailAlreadyRegisteredError } from '#src/modules/auth/domain/errors.js';
import type { PasswordPolicy } from '#src/modules/auth/domain/PasswordPolicy.js';
import type {
  AccountTokenRepository,
  OpaqueTokenGenerator,
  PasswordHasher,
  UserRepository,
} from '#src/modules/auth/domain/ports.js';
import { toUserView, type UserView } from '#src/modules/auth/domain/User.js';

export interface RegisterInput {
  token: string;
  name: string;
  password: string;
  audit: AuditContext;
}

export interface RegisterResult {
  user: UserView;
  session: StartedSession;
}

export interface RegisterUserDependencies {
  users: UserRepository;
  accountTokens: AccountTokenRepository;
  opaqueTokens: OpaqueTokenGenerator;
  policy: PasswordPolicy;
  hasher: PasswordHasher;
  sessions: SessionIssuer;
  events: SecurityEventLogger;
  clock: Clock;
}

/**
 * Alta por invitación (plan-backend F4, tarea 3; §4.5): leer el token → validar contraseña y
 * nombre → consumir → crear usuario → crear familia. El email sale siempre del token, nunca
 * del body. Si falla la creación del usuario, el administrador genera otro enlace; si falla
 * la de la sesión, la cuenta existe y se entra por login.
 */
export class RegisterUser {
  constructor(private readonly deps: RegisterUserDependencies) {}

  async execute(input: RegisterInput): Promise<RegisterResult> {
    const now = this.deps.clock.now();
    const tokenHash = this.deps.opaqueTokens.hashOf(input.token);
    const invite = await this.deps.accountTokens.findUsable(tokenHash, 'invite', now);
    if (invite === null) {
      throw new AccountTokenInvalidError();
    }
    const name = input.name.trim();
    this.deps.policy.check(input.password, { email: invite.email, name });
    if ((await this.deps.users.findByEmail(invite.email)) !== null) {
      throw new EmailAlreadyRegisteredError();
    }
    const passwordHash = await this.deps.hasher.hash(input.password);
    if (!(await this.deps.accountTokens.consume(tokenHash, 'invite', now))) {
      throw new AccountTokenInvalidError();
    }
    const user = await this.deps.users.create({ email: invite.email, name, passwordHash, now });
    const session = await this.deps.sessions.start(user.id);
    this.deps.events.log({ event: 'auth.registered', userId: user.id, ...input.audit, result: 'success' });
    return { user: toUserView(user), session };
  }
}
