import type { Request } from 'express';

import type { OpaqueTokenGenerator, RefreshTokenRepository, TokenService } from '#src/modules/auth/domain/ports.js';
import { isCurrent, type RefreshToken } from '#src/modules/auth/domain/RefreshToken.js';
import type { Clock } from '#src/shared/application/Clock.js';
import type { Id } from '#src/shared/domain/types.js';

import type { SessionCookies } from '#src/modules/auth/infrastructure/http/cookies.js';

export interface ResolvedSession {
  familyId: Id;
  userId: Id;
}

/**
 * Resuelve la sesión de una petición a partir de sus cookies. Cada resultado se calcula una
 * vez por petición: lo usan el límite, el CSRF y el controller de la misma ruta.
 */
export class SessionResolver {
  private readonly refreshCache = new WeakMap<Request, Promise<RefreshToken | null>>();
  private readonly logoutCache = new WeakMap<Request, Promise<ResolvedSession | null>>();

  constructor(
    private readonly deps: {
      cookies: SessionCookies;
      refreshTokens: RefreshTokenRepository;
      opaqueTokens: OpaqueTokenGenerator;
      tokens: TokenService;
      clock: Clock;
    },
  ) {}

  /** Token de la cookie de refresh si es vigente: conocido, sin revocar y sin caducar (puede estar rotado). */
  refresh(req: Request): Promise<RefreshToken | null> {
    let result = this.refreshCache.get(req);
    if (result === undefined) {
      result = this.findCurrentRefresh(req);
      this.refreshCache.set(req, result);
    }
    return result;
  }

  /**
   * Vínculo CSRF de la petición (D-21): access token válido → su `sid`; si no, cookie de
   * refresh vigente → su familia; si no, `null` (anónimo).
   */
  async csrfFamily(req: Request): Promise<Id | null> {
    return req.session?.sessionId ?? (await this.refresh(req))?.familyId ?? null;
  }

  /**
   * Sesión para logout (F3, tarea 12): la familia de la cookie de refresh vigente o, si falta,
   * el `sid` de un access token con firma válida aunque haya caducado, si su familia sigue viva.
   */
  logout(req: Request): Promise<ResolvedSession | null> {
    let result = this.logoutCache.get(req);
    if (result === undefined) {
      result = this.findLogoutSession(req);
      this.logoutCache.set(req, result);
    }
    return result;
  }

  private async findCurrentRefresh(req: Request): Promise<RefreshToken | null> {
    const value = this.deps.cookies.read(req, 'refresh');
    if (value === undefined) {
      return null;
    }
    const token = await this.deps.refreshTokens.findByHash(this.deps.opaqueTokens.hashOf(value));
    return token !== null && isCurrent(token, this.deps.clock.now()) ? token : null;
  }

  private async findLogoutSession(req: Request): Promise<ResolvedSession | null> {
    const refresh = await this.refresh(req);
    if (refresh !== null) {
      return { familyId: refresh.familyId, userId: refresh.userId };
    }
    const access = this.deps.cookies.read(req, 'access');
    if (access === undefined) {
      return null;
    }
    const claims = await this.deps.tokens.verifyIgnoringExpiry(access);
    if (claims === null) {
      return null;
    }
    const current = await this.deps.refreshTokens.findCurrentInFamily(claims.sessionId, this.deps.clock.now());
    return current === null ? null : { familyId: claims.sessionId, userId: claims.userId };
  }
}
