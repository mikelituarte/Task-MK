import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GetCurrentUser } from '#src/modules/auth/application/GetCurrentUser.js';
import { IssueCsrfToken } from '#src/modules/auth/application/IssueCsrfToken.js';
import { LoginUser } from '#src/modules/auth/application/LoginUser.js';
import { Logout } from '#src/modules/auth/application/Logout.js';
import { RefreshSession } from '#src/modules/auth/application/RefreshSession.js';
import { SessionIssuer, type SessionSettings } from '#src/modules/auth/application/SessionIssuer.js';
import { InvalidCredentialsError, LoginThrottledError, UnauthenticatedError } from '#src/modules/auth/domain/errors.js';
import type { PasswordHasher } from '#src/modules/auth/domain/ports.js';
import type { User } from '#src/modules/auth/domain/User.js';
import { InMemoryLoginThrottle } from '#src/modules/auth/infrastructure/persistence/InMemoryLoginThrottle.js';
import { InMemoryRefreshTokenRepository } from '#src/modules/auth/infrastructure/persistence/InMemoryRefreshTokenRepository.js';
import { InMemoryUserRepository } from '#src/modules/auth/infrastructure/persistence/InMemoryUserRepository.js';
import { CryptoOpaqueTokenGenerator } from '#src/modules/auth/infrastructure/security/CryptoOpaqueTokenGenerator.js';
import { HmacCsrfTokenService } from '#src/modules/auth/infrastructure/security/HmacCsrfTokenService.js';
import { JwtTokenService } from '#src/modules/auth/infrastructure/security/JwtTokenService.js';
import { ANONYMOUS_CSRF_BINDING } from '#src/shared/application/SessionTokens.js';
import { RecordingSecurityEvents } from '../../../../test/support/app.js';
import { MutableClock, TEST_CONFIG } from '../../../../test/support/auth.js';

/** Hasher de prueba: determinista y rápido. `verify(…, null)` cuenta como ejecución del hash. */
class FakeHasher implements PasswordHasher {
  readonly verifyCalls: (string | null)[] = [];
  rehashNeeded = false;

  hash(password: string): Promise<string> {
    return Promise.resolve(`hash:${password}`);
  }

  verify(password: string, passwordHash: string | null): Promise<boolean> {
    this.verifyCalls.push(passwordHash);
    return Promise.resolve(passwordHash !== null && passwordHash === `hash:${password}`);
  }

  needsRehash(): boolean {
    return this.rehashNeeded;
  }
}

/** Ids con el formato de ObjectId, sin depender de mongodb. */
const sequentialIds = () => {
  let next = 0;
  return { generate: () => (next += 1).toString(16).padStart(24, 'a') };
};

const SETTINGS: SessionSettings = {
  accessTtlSeconds: 900,
  refreshTtlSeconds: 7 * 86_400,
  familyTtlSeconds: 30 * 86_400,
  graceSeconds: 30,
};
const AUDIT = { ip: '203.0.113.9', requestId: 'req-1' };
const PASSWORD = 'contrasena-correcta-de-prueba';

const setup = () => {
  const clock = new MutableClock();
  const users = new InMemoryUserRepository();
  const refreshTokens = new InMemoryRefreshTokenRepository();
  const throttle = new InMemoryLoginThrottle();
  const hasher = new FakeHasher();
  const events = new RecordingSecurityEvents();
  const opaqueTokens = new CryptoOpaqueTokenGenerator();
  const tokens = new JwtTokenService(TEST_CONFIG.jwtAccessSecret, SETTINGS.accessTtlSeconds, clock);
  const csrf = new HmacCsrfTokenService(TEST_CONFIG.csrfSecret, clock);
  const sessions = new SessionIssuer({
    refreshTokens,
    opaqueTokens,
    tokens,
    csrf,
    ids: sequentialIds(),
    clock,
    settings: SETTINGS,
  });
  const user: User = users.add({
    id: '0123456789abcdef01234567',
    email: 'ana@example.com',
    name: 'Ana',
    passwordHash: `hash:${PASSWORD}`,
    disabledAt: null,
    anonymizedAt: null,
    createdAt: clock.now(),
    updatedAt: clock.now(),
  });
  const login = new LoginUser({ users, hasher, throttle, sessions, events, clock });
  const refresh = new RefreshSession({
    users,
    refreshTokens,
    opaqueTokens,
    sessions,
    events,
    clock,
    settings: SETTINGS,
  });
  return { clock, users, refreshTokens, throttle, hasher, events, tokens, csrf, sessions, user, login, refresh };
};

describe('LoginUser', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it('camino feliz: usuario, sesión nueva con sid = familia y CSRF vinculado; evento con la IP', async () => {
    const result = await ctx.login.execute({ email: ' ANA@example.com ', password: PASSWORD, audit: AUDIT });
    expect(result.user).toEqual({ id: ctx.user.id, email: 'ana@example.com', name: 'Ana' });
    expect(await ctx.tokens.verify(result.session.access.value)).toEqual({
      userId: ctx.user.id,
      sessionId: result.session.familyId,
    });
    expect(ctx.csrf.verify(result.session.csrf.value, result.session.familyId)).toBe(true);
    expect(result.session.csrf.maxAgeSeconds).toBe(SETTINGS.familyTtlSeconds);
    expect(result.session.refresh.maxAgeSeconds).toBe(SETTINGS.refreshTtlSeconds);
    expect(ctx.events.events).toEqual([
      { event: 'auth.login.succeeded', userId: ctx.user.id, ...AUDIT, result: 'success' },
    ]);
  });

  it.each([
    ['contraseña errónea', 'ana@example.com', 'otra-contrasena-cualquiera'],
    ['usuario inexistente', 'nadie@example.com', PASSWORD],
  ])('%s: INVALID_CREDENTIALS y Argon2 se ejecuta igualmente', async (_case, email, password) => {
    await expect(ctx.login.execute({ email, password, audit: AUDIT })).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(ctx.hasher.verifyCalls).toHaveLength(1);
    expect(ctx.events.events.map((event) => event.event)).toEqual(['auth.login.failed']);
  });

  it.each([
    ['bloqueado', { disabledAt: new Date() }],
    ['anonimizado', { anonymizedAt: new Date(), passwordHash: null }],
  ])('usuario %s: misma respuesta y hash contra el ficticio', async (_case, changes) => {
    ctx.users.add({ ...ctx.user, ...changes });
    await expect(ctx.login.execute({ email: ctx.user.email, password: PASSWORD, audit: AUDIT })).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
    expect(ctx.hasher.verifyCalls).toEqual([null]);
  });

  it('desde 5 fallos: 429 con Retry-After, sin calcular el hash; tras el retardo vuelve a probar', async () => {
    for (let i = 0; i < 5; i += 1) {
      await expect(ctx.login.execute({ email: 'ana@example.com', password: 'x', audit: AUDIT })).rejects.toBeInstanceOf(
        InvalidCredentialsError,
      );
    }
    const throttled = ctx.login.execute({ email: 'ana@example.com', password: PASSWORD, audit: AUDIT });
    await expect(throttled).rejects.toBeInstanceOf(LoginThrottledError);
    await expect(throttled).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 60 });
    expect(ctx.hasher.verifyCalls).toHaveLength(5);
    expect(ctx.events.events.at(-1)).toMatchObject({
      event: 'abuse.rate_limited',
      details: { limiter: 'login-account' },
    });

    ctx.clock.advance(60);
    await ctx.login.execute({ email: 'ana@example.com', password: PASSWORD, audit: AUDIT });
    expect(ctx.throttle.attempts.size).toBe(0);
  });

  it('rehace el hash si cambian los parámetros', async () => {
    ctx.hasher.rehashNeeded = true;
    const update = vi.spyOn(ctx.users, 'updatePasswordHash');
    await ctx.login.execute({ email: 'ana@example.com', password: PASSWORD, audit: AUDIT });
    expect(update).toHaveBeenCalledWith(ctx.user.id, `hash:${PASSWORD}`, ctx.clock.now());
  });
});

describe('RefreshSession', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  const started = () => ctx.sessions.start(ctx.user.id);

  it('rota el token: el sucesor hereda la familia y el anterior queda rotado', async () => {
    const session = await started();
    const next = await ctx.refresh.execute({ refreshToken: session.refresh.value, audit: AUDIT });
    expect(next.familyId).toBe(session.familyId);
    expect(next.refresh.value).not.toBe(session.refresh.value);
    expect(ctx.refreshTokens.tokens.map((token) => token.rotatedAt !== null)).toEqual([true, false]);
  });

  it('D-23: dentro de la gracia acepta el token rotado y emite otro sucesor', async () => {
    const session = await started();
    await ctx.refresh.execute({ refreshToken: session.refresh.value, audit: AUDIT });
    ctx.clock.advance(30);
    const again = await ctx.refresh.execute({ refreshToken: session.refresh.value, audit: AUDIT });
    expect(again.familyId).toBe(session.familyId);
    expect(ctx.refreshTokens.tokens).toHaveLength(3);
    expect(ctx.events.events).toEqual([]);
  });

  it('REQ-A02: fuera de la gracia revoca la familia y emite los eventos', async () => {
    const session = await started();
    const next = await ctx.refresh.execute({ refreshToken: session.refresh.value, audit: AUDIT });
    ctx.clock.advance(31);
    await expect(ctx.refresh.execute({ refreshToken: session.refresh.value, audit: AUDIT })).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
    expect(ctx.events.events.map((event) => event.event)).toEqual(['session.refresh.reused', 'session.family.revoked']);
    await expect(ctx.refresh.execute({ refreshToken: next.refresh.value, audit: AUDIT })).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it('D-35: si la familia se revoca durante la rotación, revoca también el sucesor y da 401', async () => {
    const session = await started();
    const original = ctx.refreshTokens.insert.bind(ctx.refreshTokens);
    vi.spyOn(ctx.refreshTokens, 'insert').mockImplementation(async (token) => {
      const inserted = await original(token);
      // Logout concurrente entre la rotación y la comprobación final.
      await ctx.refreshTokens.revokeFamily(session.familyId, ctx.clock.now());
      return { ...inserted, revokedAt: null };
    });
    await expect(ctx.refresh.execute({ refreshToken: session.refresh.value, audit: AUDIT })).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
    expect(ctx.refreshTokens.tokens.every((token) => token.revokedAt !== null)).toBe(true);
  });

  it('cuenta bloqueada: 401 sin rotar', async () => {
    const session = await started();
    ctx.users.add({ ...ctx.user, disabledAt: ctx.clock.now() });
    await expect(ctx.refresh.execute({ refreshToken: session.refresh.value, audit: AUDIT })).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
    expect(ctx.refreshTokens.tokens[0]?.rotatedAt).toBeNull();
  });

  it('REQ-A04: usada a diario, la familia caduca en familyExpiresAt', async () => {
    let value = (await started()).refresh.value;
    for (let day = 1; day < 30; day += 1) {
      ctx.clock.advance(86_400);
      const next = await ctx.refresh.execute({ refreshToken: value, audit: AUDIT });
      value = next.refresh.value;
      // El refresh nunca dura más que el resto de vida de la familia.
      expect(next.refresh.maxAgeSeconds).toBe(Math.min(SETTINGS.refreshTtlSeconds, (30 - day) * 86_400));
    }
    ctx.clock.advance(86_400);
    await expect(ctx.refresh.execute({ refreshToken: value, audit: AUDIT })).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it('token desconocido o caducado: 401', async () => {
    await expect(ctx.refresh.execute({ refreshToken: 'desconocido', audit: AUDIT })).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
    const session = await started();
    ctx.clock.advance(SETTINGS.refreshTtlSeconds);
    await expect(ctx.refresh.execute({ refreshToken: session.refresh.value, audit: AUDIT })).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });
});

describe('Logout, GetCurrentUser e IssueCsrfToken', () => {
  it('Logout revoca la familia y emite auth.logout; sin sesión no hace nada', async () => {
    const ctx = setup();
    const session = await ctx.sessions.start(ctx.user.id);
    const logout = new Logout({ refreshTokens: ctx.refreshTokens, events: ctx.events, clock: ctx.clock });
    await logout.execute({ session: null, audit: AUDIT });
    expect(ctx.events.events).toEqual([]);
    await logout.execute({ session: { familyId: session.familyId, userId: ctx.user.id }, audit: AUDIT });
    expect(await ctx.refreshTokens.isFamilyRevoked(session.familyId)).toBe(true);
    expect(ctx.events.events).toEqual([{ event: 'auth.logout', userId: ctx.user.id, ...AUDIT, result: 'success' }]);
  });

  it('GetCurrentUser: 401 si la cuenta está bloqueada, anonimizada o no existe', async () => {
    const ctx = setup();
    const me = new GetCurrentUser(ctx.users);
    expect(await me.execute({ userId: ctx.user.id })).toEqual({ id: ctx.user.id, email: ctx.user.email, name: 'Ana' });
    await expect(me.execute({ userId: 'ffffffffffffffffffffffff' })).rejects.toBeInstanceOf(UnauthenticatedError);
    ctx.users.add({ ...ctx.user, anonymizedAt: new Date() });
    await expect(me.execute({ userId: ctx.user.id })).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it('IssueCsrfToken: mismo token si sigue valiendo; anónimo 2 h; vinculado hasta familyExpiresAt', async () => {
    const ctx = setup();
    const issue = new IssueCsrfToken({ csrf: ctx.csrf, refreshTokens: ctx.refreshTokens, clock: ctx.clock });
    const anonymous = await issue.execute({ familyId: null, currentToken: undefined });
    expect(anonymous.cookieMaxAgeSeconds).toBe(7200);
    expect(ctx.csrf.verify(anonymous.token, ANONYMOUS_CSRF_BINDING)).toBe(true);
    expect(await issue.execute({ familyId: null, currentToken: anonymous.token })).toEqual({
      token: anonymous.token,
      cookieMaxAgeSeconds: null,
    });

    const session = await ctx.sessions.start(ctx.user.id);
    ctx.clock.advance(3600);
    const bound = await issue.execute({ familyId: session.familyId, currentToken: anonymous.token });
    expect(bound.token).not.toBe(anonymous.token);
    expect(bound.cookieMaxAgeSeconds).toBe(SETTINGS.familyTtlSeconds - 3600);
    expect(ctx.csrf.verify(bound.token, session.familyId)).toBe(true);
  });
});
