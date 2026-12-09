import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DisableUser,
  EnableUser,
  IssueInviteLink,
  IssuePasswordResetLink,
  type AccountAdministrationDependencies,
} from '#src/modules/auth/application/AccountAdministration.js';
import { ChangePassword } from '#src/modules/auth/application/ChangePassword.js';
import { PreviewInvite } from '#src/modules/auth/application/PreviewInvite.js';
import { RegisterUser } from '#src/modules/auth/application/RegisterUser.js';
import { ResetPassword } from '#src/modules/auth/application/ResetPassword.js';
import { RevokeAllSessions } from '#src/modules/auth/application/RevokeAllSessions.js';
import { SessionIssuer } from '#src/modules/auth/application/SessionIssuer.js';
import {
  AccountTokenInvalidError,
  EmailAlreadyRegisteredError,
  InvalidCurrentPasswordError,
  PasswordPolicyError,
  UserNotFoundError,
} from '#src/modules/auth/domain/errors.js';
import { PasswordPolicy } from '#src/modules/auth/domain/PasswordPolicy.js';
import type { PasswordHasher } from '#src/modules/auth/domain/ports.js';
import { InMemoryAccountTokenRepository } from '#src/modules/auth/infrastructure/persistence/InMemoryAccountTokenRepository.js';
import { InMemoryRefreshTokenRepository } from '#src/modules/auth/infrastructure/persistence/InMemoryRefreshTokenRepository.js';
import { InMemoryUserRepository } from '#src/modules/auth/infrastructure/persistence/InMemoryUserRepository.js';
import { CryptoOpaqueTokenGenerator } from '#src/modules/auth/infrastructure/security/CryptoOpaqueTokenGenerator.js';
import { HmacCsrfTokenService } from '#src/modules/auth/infrastructure/security/HmacCsrfTokenService.js';
import { JwtTokenService } from '#src/modules/auth/infrastructure/security/JwtTokenService.js';
import { RecordingSecurityEvents } from '../../../../test/support/app.js';
import { MutableClock, TEST_CONFIG } from '../../../../test/support/auth.js';

const fakeHasher: PasswordHasher = {
  hash: (password) => Promise.resolve(`hash:${password}`),
  verify: (password, hash) => Promise.resolve(hash !== null && hash === `hash:${password}`),
  needsRehash: () => false,
};

const AUDIT = { ip: '203.0.113.4', requestId: 'req-4' };
const PASSWORD = 'una-contrasena-nueva-valida';
const COMMON = 'passwordpassword';

const setup = () => {
  const clock = new MutableClock();
  const users = new InMemoryUserRepository();
  const accountTokens = new InMemoryAccountTokenRepository();
  const refreshTokens = new InMemoryRefreshTokenRepository();
  const opaqueTokens = new CryptoOpaqueTokenGenerator();
  const events = new RecordingSecurityEvents();
  const policy = new PasswordPolicy({ contains: (password) => password === COMMON });
  let ids = 0;
  const sessions = new SessionIssuer({
    refreshTokens,
    opaqueTokens,
    tokens: new JwtTokenService(TEST_CONFIG.jwtAccessSecret, 900, clock),
    csrf: new HmacCsrfTokenService(TEST_CONFIG.csrfSecret, clock),
    ids: { generate: () => (ids += 1).toString(16).padStart(24, 'f') },
    clock,
    settings: { accessTtlSeconds: 900, refreshTtlSeconds: 604_800, familyTtlSeconds: 2_592_000, graceSeconds: 30 },
  });
  const admin: AccountAdministrationDependencies = {
    users,
    accountTokens,
    refreshTokens,
    opaqueTokens,
    events,
    clock,
    appUrl: 'https://localhost',
  };
  const deps = {
    users,
    accountTokens,
    refreshTokens,
    opaqueTokens,
    policy,
    hasher: fakeHasher,
    sessions,
    events,
    clock,
  };
  return {
    ...deps,
    admin,
    register: new RegisterUser(deps),
    preview: new PreviewInvite(deps),
    reset: new ResetPassword(deps),
    change: new ChangePassword(deps),
    revokeAll: new RevokeAllSessions(deps),
    invite: async (email: string) => tokenOf(await new IssueInviteLink(admin).execute({ email })),
  };
};

const tokenOf = (link: string): string => link.split('#token=')[1] ?? '';

describe('IssueInviteLink e IssuePasswordResetLink', () => {
  it('enlace APP_URL/register#token=… de 7 días; solo el hash se guarda', async () => {
    const ctx = setup();
    const link = await new IssueInviteLink(ctx.admin).execute({ email: ' Nueva@Example.com ' });
    expect(link).toMatch(/^https:\/\/localhost\/register#token=[A-Za-z0-9_-]{43}$/);
    expect(ctx.accountTokens.tokens).toEqual([
      expect.objectContaining({
        type: 'invite',
        email: 'nueva@example.com',
        tokenHash: ctx.opaqueTokens.hashOf(tokenOf(link)),
        expiresAt: new Date(ctx.clock.now().getTime() + 7 * 86_400_000),
      }),
    ]);
    expect(JSON.stringify(ctx.accountTokens.tokens)).not.toContain(tokenOf(link));
  });

  it('D-42: invitar a una cuenta existente falla sin crear token', async () => {
    const ctx = setup();
    await ctx.users.create({ email: 'ya@example.com', name: 'Ya', passwordHash: 'h', now: ctx.clock.now() });
    await expect(new IssueInviteLink(ctx.admin).execute({ email: 'YA@example.com' })).rejects.toBeInstanceOf(
      EmailAlreadyRegisteredError,
    );
    expect(ctx.accountTokens.tokens).toEqual([]);
  });

  it('reset: enlace /reset-password de 1 hora; sin cuenta, error', async () => {
    const ctx = setup();
    await expect(new IssuePasswordResetLink(ctx.admin).execute({ email: 'nadie@example.com' })).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
    await ctx.users.create({ email: 'ana@example.com', name: 'Ana', passwordHash: 'h', now: ctx.clock.now() });
    const link = await new IssuePasswordResetLink(ctx.admin).execute({ email: 'ana@example.com' });
    expect(link).toMatch(/^https:\/\/localhost\/reset-password#token=[A-Za-z0-9_-]{43}$/);
    expect(ctx.accountTokens.tokens[0]?.expiresAt).toEqual(new Date(ctx.clock.now().getTime() + 3_600_000));
  });
});

describe('RegisterUser y PreviewInvite', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it('preview devuelve el email sin consumir; register crea usuario y sesión con el email del token', async () => {
    const token = await ctx.invite('alta@example.com');
    expect(await ctx.preview.execute({ token })).toEqual({ email: 'alta@example.com' });
    const result = await ctx.register.execute({ token, name: '  Alta Nueva ', password: PASSWORD, audit: AUDIT });
    expect(result.user).toMatchObject({ email: 'alta@example.com', name: 'Alta Nueva' });
    expect(result.session.csrf.value).not.toBe('');
    expect(ctx.events.events).toEqual([
      { event: 'auth.registered', userId: result.user.id, ...AUDIT, result: 'success' },
    ]);
    // Un solo uso: preview y register vuelven a dar 422.
    await expect(ctx.preview.execute({ token })).rejects.toBeInstanceOf(AccountTokenInvalidError);
    await expect(
      ctx.register.execute({ token, name: 'Otra', password: PASSWORD, audit: AUDIT }),
    ).rejects.toBeInstanceOf(AccountTokenInvalidError);
  });

  it('token caducado, de otro tipo o desconocido: 422 sin distinguir la causa', async () => {
    const token = await ctx.invite('caduca@example.com');
    ctx.clock.advance(7 * 86_400);
    await expect(ctx.preview.execute({ token })).rejects.toBeInstanceOf(AccountTokenInvalidError);
    await ctx.users.create({ email: 'ana@example.com', name: 'Ana', passwordHash: 'h', now: ctx.clock.now() });
    const reset = tokenOf(await new IssuePasswordResetLink(ctx.admin).execute({ email: 'ana@example.com' }));
    await expect(ctx.preview.execute({ token: reset })).rejects.toBeInstanceOf(AccountTokenInvalidError);
    await expect(ctx.preview.execute({ token: 'desconocido' })).rejects.toBeInstanceOf(AccountTokenInvalidError);
  });

  it('la política se aplica con el email del token y el nombre, sin consumir el token', async () => {
    const token = await ctx.invite('politica@example.com');
    for (const [password, violation] of [
      [COMMON, 'common'],
      ['POLITICA@example.com', 'matches_email'],
      ['Nombre Largo De Prueba', 'matches_name'],
    ] as const) {
      await expect(
        ctx.register.execute({ token, name: 'nombre largo de prueba', password, audit: AUDIT }),
      ).rejects.toMatchObject({ violation });
    }
    expect(ctx.accountTokens.tokens[0]?.usedAt).toBeNull();
  });

  it('email ya registrado: 409 sin consumir el token', async () => {
    const token = await ctx.invite('doble@example.com');
    await ctx.users.create({ email: 'doble@example.com', name: 'Doble', passwordHash: 'h', now: ctx.clock.now() });
    await expect(
      ctx.register.execute({ token, name: 'Doble', password: PASSWORD, audit: AUDIT }),
    ).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);
    expect(ctx.accountTokens.tokens[0]?.usedAt).toBeNull();
  });
});

describe('ResetPassword, ChangePassword y RevokeAllSessions', () => {
  const withUser = async () => {
    const ctx = setup();
    const user = await ctx.users.create({
      email: 'ana@example.com',
      name: 'Ana',
      passwordHash: 'hash:contrasena-antigua-larga',
      now: ctx.clock.now(),
    });
    const first = await ctx.sessions.start(user.id);
    const second = await ctx.sessions.start(user.id);
    return { ctx, user, first, second };
  };

  it('reset: cambia el hash, revoca todas las familias, emite el evento y no crea sesión', async () => {
    const { ctx, user, first, second } = await withUser();
    const token = tokenOf(await new IssuePasswordResetLink(ctx.admin).execute({ email: user.email }));
    await ctx.reset.execute({ token, password: PASSWORD, audit: AUDIT });
    expect((await ctx.users.findById(user.id))?.passwordHash).toBe(`hash:${PASSWORD}`);
    expect(await ctx.refreshTokens.isFamilyRevoked(first.familyId)).toBe(true);
    expect(await ctx.refreshTokens.isFamilyRevoked(second.familyId)).toBe(true);
    expect(ctx.events.events.map((event) => event.event)).toEqual(['auth.password.reset']);
    await expect(ctx.reset.execute({ token, password: PASSWORD, audit: AUDIT })).rejects.toBeInstanceOf(
      AccountTokenInvalidError,
    );
  });

  it('reset: si falla la revocación, la contraseña ya está cambiada y el evento registrado (D-07)', async () => {
    const { ctx, user } = await withUser();
    const token = tokenOf(await new IssuePasswordResetLink(ctx.admin).execute({ email: user.email }));
    vi.spyOn(ctx.refreshTokens, 'revokeAllForUser').mockRejectedValueOnce(new Error('caída'));
    await expect(ctx.reset.execute({ token, password: PASSWORD, audit: AUDIT })).rejects.toThrow('caída');
    expect((await ctx.users.findById(user.id))?.passwordHash).toBe(`hash:${PASSWORD}`);
    expect(ctx.events.events.map((event) => event.event)).toEqual(['auth.password.reset']);
  });

  it('REQ-A05: cambiar la contraseña revoca las demás familias y mantiene la actual', async () => {
    const { ctx, user, first, second } = await withUser();
    await ctx.change.execute({
      userId: user.id,
      sessionId: second.familyId,
      currentPassword: 'contrasena-antigua-larga',
      newPassword: PASSWORD,
      audit: AUDIT,
    });
    expect(await ctx.refreshTokens.isFamilyRevoked(first.familyId)).toBe(true);
    expect(await ctx.refreshTokens.isFamilyRevoked(second.familyId)).toBe(false);
    expect(ctx.events.events.map((event) => event.event)).toEqual(['auth.password.changed']);
  });

  it('cambio: contraseña actual errónea da 422; la política, 400 antes de calcular el hash', async () => {
    const { ctx, user, second } = await withUser();
    const input = { userId: user.id, sessionId: second.familyId, audit: AUDIT };
    await expect(
      ctx.change.execute({ ...input, currentPassword: 'erronea', newPassword: PASSWORD }),
    ).rejects.toBeInstanceOf(InvalidCurrentPasswordError);
    await expect(
      ctx.change.execute({ ...input, currentPassword: 'erronea', newPassword: COMMON }),
    ).rejects.toBeInstanceOf(PasswordPolicyError);
    expect((await ctx.users.findById(user.id))?.passwordHash).toBe('hash:contrasena-antigua-larga');
  });

  it('revoke-all revoca también la sesión actual (D-30)', async () => {
    const { ctx, user, first, second } = await withUser();
    await ctx.revokeAll.execute({ userId: user.id, audit: AUDIT });
    expect(await ctx.refreshTokens.isFamilyRevoked(first.familyId)).toBe(true);
    expect(await ctx.refreshTokens.isFamilyRevoked(second.familyId)).toBe(true);
    expect(ctx.events.events).toEqual([
      expect.objectContaining({ event: 'session.family.revoked', details: { reason: 'revoke_all' } }),
    ]);
  });
});

describe('DisableUser y EnableUser', () => {
  it('disable fija disabledAt y revoca; enable lo quita; eventos sin IP ni requestId', async () => {
    const ctx = setup();
    const user = await ctx.users.create({ email: 'b@example.com', name: 'B', passwordHash: 'h', now: ctx.clock.now() });
    const session = await ctx.sessions.start(user.id);
    await new DisableUser(ctx.admin).execute({ email: 'B@example.com' });
    expect((await ctx.users.findById(user.id))?.disabledAt).toEqual(ctx.clock.now());
    expect(await ctx.refreshTokens.isFamilyRevoked(session.familyId)).toBe(true);
    await new EnableUser(ctx.admin).execute({ email: 'b@example.com' });
    expect((await ctx.users.findById(user.id))?.disabledAt).toBeNull();
    expect(ctx.events.events).toEqual([
      { event: 'account.disabled', userId: user.id, ip: null, requestId: null, result: 'success' },
      { event: 'account.enabled', userId: user.id, ip: null, requestId: null, result: 'success' },
    ]);
    await expect(new DisableUser(ctx.admin).execute({ email: 'nadie@example.com' })).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
  });
});
