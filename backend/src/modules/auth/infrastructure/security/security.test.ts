import { SignJWT, UnsecuredJWT } from 'jose';
import { describe, expect, it, vi } from 'vitest';

import {
  ARGON2_PARAMETERS,
  Argon2PasswordHasher,
  MAX_CONCURRENT_HASHES,
  type Argon2Functions,
} from '#src/modules/auth/infrastructure/security/Argon2PasswordHasher.js';
import { CryptoOpaqueTokenGenerator } from '#src/modules/auth/infrastructure/security/CryptoOpaqueTokenGenerator.js';
import { HmacCsrfTokenService } from '#src/modules/auth/infrastructure/security/HmacCsrfTokenService.js';
import {
  JWT_AUDIENCE,
  JWT_ISSUER,
  JwtTokenService,
} from '#src/modules/auth/infrastructure/security/JwtTokenService.js';
import { MutableClock, TEST_CONFIG } from '../../../../../test/support/auth.js';

const USER = '0123456789abcdef01234567';
const SID = '89abcdef0123456789abcdef';
const SECRET = TEST_CONFIG.jwtAccessSecret;
const key = (secret: string) => new TextEncoder().encode(secret);

/** Token firmado con las opciones indicadas, para los casos de REQ-A09. */
const forge = async (
  clock: MutableClock,
  overrides: { alg?: string; secret?: string; iss?: string; aud?: string; omit?: 'jti' | 'sid' } = {},
) => {
  const now = Math.floor(clock.now().getTime() / 1000);
  const jwt = new SignJWT(overrides.omit === 'sid' ? {} : { sid: SID })
    .setProtectedHeader({ alg: overrides.alg ?? 'HS256' })
    .setSubject(USER)
    .setIssuer(overrides.iss ?? JWT_ISSUER)
    .setAudience(overrides.aud ?? JWT_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + 900);
  if (overrides.omit !== 'jti') {
    jwt.setJti('jti-de-prueba');
  }
  return jwt.sign(key(overrides.secret ?? SECRET));
};

describe('JwtTokenService (REQ-A09)', () => {
  const clock = new MutableClock();
  const service = new JwtTokenService(SECRET, 900, clock);

  it('firma HS256 con sub, sid, iss, aud, iat, exp y jti, y lo verifica', async () => {
    const { token, expiresAt } = await service.sign({ userId: USER, sessionId: SID });
    const [header = '', payload = ''] = token.split('.');
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toEqual({
      sub: USER,
      sid: SID,
      iss: 'task-mk',
      aud: 'task-mk-api',
      iat: clock.now().getTime() / 1000,
      exp: clock.now().getTime() / 1000 + 900,
      jti: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
    });
    expect(expiresAt.getTime() - clock.now().getTime()).toBe(900_000);
    expect(await service.verify(token)).toEqual({ userId: USER, sessionId: SID });
    expect(await service.verify(await forge(clock))).toEqual({ userId: USER, sessionId: SID });
  });

  it.each([
    [
      'alg: none',
      () =>
        Promise.resolve(
          new UnsecuredJWT({ sid: SID, jti: 'x' })
            .setSubject(USER)
            .setIssuer(JWT_ISSUER)
            .setAudience(JWT_AUDIENCE)
            .setIssuedAt()
            .setExpirationTime('15m')
            .encode(),
        ),
    ],
    ['otro algoritmo (HS512)', () => forge(clock, { alg: 'HS512' })],
    ['otro iss', () => forge(clock, { iss: 'otro-emisor' })],
    ['otro aud', () => forge(clock, { aud: 'otra-api' })],
    ['otro secreto', () => forge(clock, { secret: 'otro-secreto-de-al-menos-32-bytes-0000' })],
    ['sin jti', () => forge(clock, { omit: 'jti' })],
    ['sin sid', () => forge(clock, { omit: 'sid' })],
    ['no es un JWT', () => Promise.resolve('no-es-un-jwt')],
  ])('%s: rechazado', async (_case, make) => {
    const token = await make();
    expect(await service.verify(token)).toBeNull();
    expect(await service.verifyIgnoringExpiry(token)).toBeNull();
  });

  it('usa la hora del Clock: caducado da null; solo verifyIgnoringExpiry lo acepta (logout)', async () => {
    const localClock = new MutableClock();
    const local = new JwtTokenService(SECRET, 900, localClock);
    const { token } = await local.sign({ userId: USER, sessionId: SID });
    localClock.advance(899);
    expect(await local.verify(token)).not.toBeNull();
    localClock.advance(1);
    expect(await local.verify(token)).toBeNull();
    localClock.advance(86_400);
    expect(await local.verifyIgnoringExpiry(token)).toEqual({ userId: USER, sessionId: SID });
    const otherSecret = new JwtTokenService('otro-secreto-de-al-menos-32-bytes-0000', 900, localClock);
    expect(await otherSecret.verifyIgnoringExpiry(token)).toBeNull();
  });
});

describe('HmacCsrfTokenService', () => {
  const clock = new MutableClock();
  const service = new HmacCsrfTokenService(TEST_CONFIG.csrfSecret, clock);
  const expiresAt = new Date(clock.now().getTime() + 7200_000);

  it('formato random.exp.hmac, válido solo para su vínculo y hasta exp', () => {
    const token = service.issue('anon', expiresAt);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}\.\d+\.[A-Za-z0-9_-]{43}$/);
    expect(token.split('.')[1]).toBe(String(expiresAt.getTime() / 1000));
    expect(service.verify(token, 'anon')).toBe(true);
    expect(service.verify(token, SID)).toBe(false);
    expect(service.verify(service.issue(SID, expiresAt), 'anon')).toBe(false);
    expect(service.issue('anon', expiresAt)).not.toBe(token);
  });

  it('REQ-C02: caducado con el Clock simulado', () => {
    const local = new MutableClock();
    const csrf = new HmacCsrfTokenService(TEST_CONFIG.csrfSecret, local);
    const token = csrf.issue('anon', new Date(local.now().getTime() + 7200_000));
    local.advance(7199);
    expect(csrf.verify(token, 'anon')).toBe(true);
    local.advance(1);
    expect(csrf.verify(token, 'anon')).toBe(false);
  });

  it('rechaza tokens manipulados, de otro secreto o con formato no válido', () => {
    const token = service.issue('anon', expiresAt);
    const [random = '', exp = '', mac = ''] = token.split('.');
    const later = String(Number(exp) + 3600);
    const other = new HmacCsrfTokenService('otro-secreto-csrf-de-al-menos-32-bytes', clock);
    for (const forged of [
      `${random}.${later}.${mac}`,
      `${random.replace(/^./, random.startsWith('A') ? 'B' : 'A')}.${exp}.${mac}`,
      `${random}.${exp}.${mac.slice(0, -1)}`,
      `${random}.${exp}`,
      `${token}.extra`,
      other.issue('anon', expiresAt),
      '',
    ]) {
      expect(service.verify(forged, 'anon')).toBe(false);
    }
  });
});

describe('CryptoOpaqueTokenGenerator', () => {
  it('256 bits en base64url y SHA-256 hexadecimal', () => {
    const generator = new CryptoOpaqueTokenGenerator();
    const { value, hash } = generator.generate();
    expect(Buffer.from(value, 'base64url')).toHaveLength(32);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(generator.hashOf(value)).toBe(hash);
    expect(generator.generate().value).not.toBe(value);
  });
});

describe('Argon2PasswordHasher (D-36)', () => {
  it('Argon2id con m = 19 MiB, t = 2, p = 1', async () => {
    const hasher = await Argon2PasswordHasher.create();
    const hash = await hasher.hash('una-contrasena-de-prueba');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await hasher.verify('una-contrasena-de-prueba', hash)).toBe(true);
    expect(await hasher.verify('otra-contrasena-de-prueba', hash)).toBe(false);
    expect(await hasher.verify('una-contrasena-de-prueba', 'no-es-un-hash')).toBe(false);
    expect(hasher.needsRehash(hash)).toBe(false);
    expect(hasher.needsRehash('$argon2id$v=19$m=4096,t=3,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaA')).toBe(true);
  });

  it('REQ-A08: sin hash real ejecuta Argon2 contra el hash ficticio y devuelve false', async () => {
    const real = await import('argon2');
    const hash = vi.fn((password: string, options: typeof ARGON2_PARAMETERS) => real.hash(password, options));
    const verify = vi.fn((digest: string, password: string) => real.verify(digest, password));
    const functions: Argon2Functions = { hash, verify, needsRehash: () => false };
    const hasher = await Argon2PasswordHasher.create(functions);
    // El hash ficticio se crea al arrancar.
    expect(hash).toHaveBeenCalledTimes(1);
    const dummy: unknown = await hash.mock.results[0]?.value;
    expect(await hasher.verify('cualquier-contrasena', null)).toBe(false);
    expect(verify).toHaveBeenCalledWith(dummy, 'cualquier-contrasena');
  });

  it(`como mucho ${MAX_CONCURRENT_HASHES} hashes simultáneos; el resto espera en cola`, async () => {
    let running = 0;
    let peak = 0;
    const slow = async <T>(value: T): Promise<T> => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return value;
    };
    const hasher = await Argon2PasswordHasher.create({
      hash: () => slow('$argon2id$hash'),
      verify: () => slow(true),
      needsRehash: () => false,
    });
    peak = 0;
    const results = await Promise.all(Array.from({ length: 12 }, () => hasher.verify('x', '$argon2id$hash')));
    expect(results.every(Boolean)).toBe(true);
    expect(peak).toBe(MAX_CONCURRENT_HASHES);
  });
});
