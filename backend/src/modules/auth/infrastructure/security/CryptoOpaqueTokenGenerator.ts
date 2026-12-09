import { createHash, randomBytes } from 'node:crypto';

import type { OpaqueToken, OpaqueTokenGenerator } from '#src/modules/auth/domain/ports.js';

/** Tokens opacos de 256 bits en base64url; se guarda solo su SHA-256 en hexadecimal (D-38). */
export class CryptoOpaqueTokenGenerator implements OpaqueTokenGenerator {
  generate(): OpaqueToken {
    const value = randomBytes(32).toString('base64url');
    return { value, hash: this.hashOf(value) };
  }

  hashOf(value: string): string {
    return createHash('sha256').update(value, 'utf8').digest('hex');
  }
}
