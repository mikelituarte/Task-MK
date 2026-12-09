import { createHmac, randomBytes } from 'node:crypto';

import type { Clock } from '#src/shared/application/Clock.js';
import type { CsrfTokenService } from '#src/shared/application/SessionTokens.js';
import { constantTimeEqual } from '#src/shared/infrastructure/http/middlewares/csrf.js';

/**
 * Token CSRF firmado (plan-backend F3, tarea 4):
 * `random(32 bytes) . exp . HMAC-SHA256(CSRF_SECRET, vínculo . random . exp)`,
 * con `random` y la firma en base64url y `exp` en segundos Unix. El vínculo es el `sid`
 * (familia) o `anon`, y no viaja en el token.
 */
const BASE64URL_32_BYTES = /^[A-Za-z0-9_-]{43}$/;
const UNIX_SECONDS = /^[1-9]\d{0,11}$/;

export class HmacCsrfTokenService implements CsrfTokenService {
  constructor(
    private readonly secret: string,
    private readonly clock: Clock,
  ) {}

  issue(binding: string, expiresAt: Date): string {
    const random = randomBytes(32).toString('base64url');
    const exp = String(Math.floor(expiresAt.getTime() / 1000));
    return `${random}.${exp}.${this.signature(binding, random, exp)}`;
  }

  verify(token: string, binding: string): boolean {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return false;
    }
    const [random = '', exp = '', signature = ''] = parts;
    if (!BASE64URL_32_BYTES.test(random) || !UNIX_SECONDS.test(exp) || !BASE64URL_32_BYTES.test(signature)) {
      return false;
    }
    if (!constantTimeEqual(signature, this.signature(binding, random, exp))) {
      return false;
    }
    return Number(exp) * 1000 > this.clock.now().getTime();
  }

  private signature(binding: string, random: string, exp: string): string {
    return createHmac('sha256', this.secret).update(`${binding}.${random}.${exp}`).digest('base64url');
  }
}
