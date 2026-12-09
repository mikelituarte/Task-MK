import type { Clock } from '#src/shared/application/Clock.js';
import { ANONYMOUS_CSRF_BINDING, type CsrfTokenService } from '#src/shared/application/SessionTokens.js';
import type { Id } from '#src/shared/domain/types.js';

import type { RefreshTokenRepository } from '#src/modules/auth/domain/ports.js';
import { ANONYMOUS_CSRF_TTL_SECONDS, secondsUntil } from '#src/modules/auth/application/SessionIssuer.js';

export interface IssueCsrfInput {
  /** Familia de la sesión resuelta según D-21, o `null` sin sesión. */
  familyId: Id | null;
  /** Token de la cookie CSRF actual, si la hay. */
  currentToken: string | undefined;
}

export interface IssueCsrfResult {
  token: string;
  /** `Max-Age` de la cookie si el token es nuevo; `null` si se devuelve el mismo y no hay que fijarla. */
  cookieMaxAgeSeconds: number | null;
}

export interface IssueCsrfTokenDependencies {
  csrf: CsrfTokenService;
  refreshTokens: RefreshTokenRepository;
  clock: Clock;
}

/**
 * `GET /auth/csrf` (plan-backend F3, tarea 8): si la cookie ya tiene un token válido para el
 * vínculo, devuelve el mismo; si no, emite uno. Anónimo: 2 horas. Vinculado: hasta
 * `familyExpiresAt`.
 */
export class IssueCsrfToken {
  constructor(private readonly deps: IssueCsrfTokenDependencies) {}

  async execute(input: IssueCsrfInput): Promise<IssueCsrfResult> {
    const binding = input.familyId ?? ANONYMOUS_CSRF_BINDING;
    if (input.currentToken !== undefined && this.deps.csrf.verify(input.currentToken, binding)) {
      return { token: input.currentToken, cookieMaxAgeSeconds: null };
    }
    const now = this.deps.clock.now();
    const anonymousExpiry = new Date(now.getTime() + ANONYMOUS_CSRF_TTL_SECONDS * 1000);
    const familyToken =
      input.familyId === null ? null : await this.deps.refreshTokens.findCurrentInFamily(input.familyId, now);
    const expiresAt = familyToken?.familyExpiresAt ?? anonymousExpiry;
    return { token: this.deps.csrf.issue(binding, expiresAt), cookieMaxAgeSeconds: secondsUntil(expiresAt, now) };
  }
}
