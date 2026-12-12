import type { Clock } from '#src/shared/application/Clock.js';
import type { SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';

import { ACCOUNT_TOKEN_TTL_SECONDS, type AccountTokenType } from '#src/modules/auth/domain/AccountToken.js';
import { EmailAlreadyRegisteredError, UserNotFoundError } from '#src/modules/auth/domain/errors.js';
import type {
  AccountTokenRepository,
  OpaqueTokenGenerator,
  RefreshTokenRepository,
  UserRepository,
} from '#src/modules/auth/domain/ports.js';
import { normalizeEmail, type User } from '#src/modules/auth/domain/User.js';

/**
 * Casos de uso de los comandos de administración (plan-backend F4, tarea 7; §8.12). Los ejecuta
 * una persona con el CLI: los eventos van sin IP ni `requestId`.
 */

export interface AccountAdministrationDependencies {
  users: UserRepository;
  accountTokens: AccountTokenRepository;
  refreshTokens: RefreshTokenRepository;
  opaqueTokens: OpaqueTokenGenerator;
  events: SecurityEventLogger;
  clock: Clock;
  /** Origen de `APP_URL`, base de los enlaces. */
  appUrl: string;
}

interface LinkKind {
  type: AccountTokenType;
  path: string;
}

const INVITE_LINK: LinkKind = { type: 'invite', path: '/register' };
const RESET_LINK: LinkKind = { type: 'password_reset', path: '/reset-password' };

const CLI_AUDIT = { ip: null, requestId: null } as const;

/** Enlace con el token en el fragmento (`#token=…`): el fragmento no viaja al servidor ni a los logs de acceso. */
const issueLink = async (
  deps: AccountAdministrationDependencies,
  { type, path }: LinkKind,
  email: string,
): Promise<string> => {
  const now = deps.clock.now();
  const token = deps.opaqueTokens.generate();
  await deps.accountTokens.insert({
    tokenHash: token.hash,
    type,
    email,
    expiresAt: new Date(now.getTime() + ACCOUNT_TOKEN_TTL_SECONDS[type] * 1000),
  });
  return `${deps.appUrl}${path}#token=${token.value}`;
};

const findExisting = async (users: UserRepository, email: string): Promise<User> => {
  const user = await users.findByEmail(normalizeEmail(email));
  if (user === null || user.anonymizedAt !== null) {
    throw new UserNotFoundError();
  }
  return user;
};

/** `invite-user`: token `invite` de 7 días. Con una cuenta existente, error y sin enlace (D-42). */
export class IssueInviteLink {
  constructor(private readonly deps: AccountAdministrationDependencies) {}

  async execute(input: { email: string }): Promise<string> {
    const email = normalizeEmail(input.email);
    if ((await this.deps.users.findByEmail(email)) !== null) {
      throw new EmailAlreadyRegisteredError();
    }
    return issueLink(this.deps, INVITE_LINK, email);
  }
}

/** `reset-password`: token `password_reset` de 1 hora para una cuenta existente. */
export class IssuePasswordResetLink {
  constructor(private readonly deps: AccountAdministrationDependencies) {}

  async execute(input: { email: string }): Promise<string> {
    const user = await findExisting(this.deps.users, input.email);
    return issueLink(this.deps, RESET_LINK, user.email);
  }
}

/** `disable-user`: fija `disabledAt` y revoca todas las familias (§4.5). Idempotente. */
export class DisableUser {
  constructor(private readonly deps: AccountAdministrationDependencies) {}

  async execute(input: { email: string }): Promise<void> {
    const user = await findExisting(this.deps.users, input.email);
    const now = this.deps.clock.now();
    if (user.disabledAt === null) {
      await this.deps.users.setDisabledAt(user.id, now, now);
    }
    // login y refresh ya comprueban disabledAt: el bloqueo es efectivo desde el paso anterior.
    await this.deps.refreshTokens.revokeAllForUser(user.id, now);
    this.deps.events.log({ event: 'account.disabled', userId: user.id, ...CLI_AUDIT, result: 'success' });
  }
}

/** `enable-user`: quita `disabledAt`. Idempotente. */
export class EnableUser {
  constructor(private readonly deps: AccountAdministrationDependencies) {}

  async execute(input: { email: string }): Promise<void> {
    const user = await findExisting(this.deps.users, input.email);
    const now = this.deps.clock.now();
    await this.deps.users.setDisabledAt(user.id, null, now);
    this.deps.events.log({ event: 'account.enabled', userId: user.id, ...CLI_AUDIT, result: 'success' });
  }
}
