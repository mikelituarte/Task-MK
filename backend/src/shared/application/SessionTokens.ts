import type { Id } from '#src/shared/domain/types.js';

/**
 * Puertos de sesión que usan los middlewares de `shared` (plan-backend §3.3, regla 9).
 * Los implementa el módulo `auth`; `shared` nunca importa módulos.
 */

/** Sesión leída de un access token válido. `sessionId` es el `sid`: el `familyId` del refresh. */
export interface AccessSession {
  userId: Id;
  sessionId: Id;
}

export interface AccessTokenVerifier {
  /** Sesión del token, o `null` si la firma, los claims o la caducidad no son válidos. Nunca lanza. */
  verify(token: string): Promise<AccessSession | null>;
}

/** Vínculo de un token CSRF sin sesión (plan-backend F3, tarea 4). */
export const ANONYMOUS_CSRF_BINDING = 'anon';

export interface CsrfTokenService {
  /** Emite un token para el vínculo (`sid`, familia o `anon`) que caduca en `expiresAt`. */
  issue(binding: string, expiresAt: Date): string;
  /** `true` si el token tiene formato válido, firma válida para el vínculo y no ha caducado. */
  verify(token: string, binding: string): boolean;
}
