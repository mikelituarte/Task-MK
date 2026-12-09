import type { Clock } from '#src/shared/application/Clock.js';

import { AccountTokenInvalidError } from '#src/modules/auth/domain/errors.js';
import type { AccountTokenRepository, OpaqueTokenGenerator } from '#src/modules/auth/domain/ports.js';

/** `POST /auth/register/preview` (D-01): email de una invitación vigente, sin consumirla. */
export class PreviewInvite {
  constructor(
    private readonly deps: { accountTokens: AccountTokenRepository; opaqueTokens: OpaqueTokenGenerator; clock: Clock },
  ) {}

  async execute(input: { token: string }): Promise<{ email: string }> {
    const invite = await this.deps.accountTokens.findUsable(
      this.deps.opaqueTokens.hashOf(input.token),
      'invite',
      this.deps.clock.now(),
    );
    if (invite === null) {
      throw new AccountTokenInvalidError();
    }
    return { email: invite.email };
  }
}
