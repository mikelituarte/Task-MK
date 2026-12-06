import { describe, expect, it } from 'vitest';

import { ConfigError, CONFIG_KEYS, loadConfig } from '#src/shared/infrastructure/config/config.js';
import { TEST_ENV } from '../../../../test/support/app.js';

const SECRETS = [
  TEST_ENV['JWT_ACCESS_SECRET'],
  TEST_ENV['CSRF_SECRET'],
  TEST_ENV['LOGIN_THROTTLE_SECRET'],
  'test-password',
] as const;

const problemsFor = (env: Record<string, string | undefined>): readonly string[] => {
  try {
    loadConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    const configError = error as ConfigError;
    // REQ-I03: el mensaje nunca incluye el valor de un secreto.
    for (const value of [...SECRETS, ...Object.values(env)]) {
      // El marcador CHANGE_ME es público: el mensaje lo nombra a propósito.
      if (value !== undefined && value.length >= 8 && !['production', 'development', 'CHANGE_ME'].includes(value)) {
        expect(configError.message).not.toContain(value);
      }
    }
    return configError.problems;
  }
  throw new Error('loadConfig no ha rechazado la configuración');
};

const withEnv = (changes: Record<string, string | undefined>): Record<string, string | undefined> => ({
  ...TEST_ENV,
  ...changes,
});

describe('loadConfig', () => {
  it('acepta la configuración completa y la normaliza', () => {
    const config = loadConfig({ ...TEST_ENV, PATH: '/usr/bin', HOSTNAME: 'backend' });
    expect(config).toEqual({
      nodeEnv: 'test',
      port: 3000,
      mongodbUri: TEST_ENV['MONGODB_URI'],
      jwtAccessSecret: TEST_ENV['JWT_ACCESS_SECRET'],
      jwtAccessTtlSeconds: 900,
      refreshTtlSeconds: 604_800,
      refreshFamilyTtlSeconds: 2_592_000,
      refreshGraceSeconds: 30,
      csrfSecret: TEST_ENV['CSRF_SECRET'],
      loginThrottleSecret: TEST_ENV['LOGIN_THROTTLE_SECRET'],
      cookieSecure: false,
      appUrl: 'http://localhost:5173',
      logLevel: 'info',
      trustProxy: 1,
    });
  });

  it('lee exactamente las variables de backend.env.example más NODE_ENV, COOKIE_SECURE y TRUST_PROXY', () => {
    expect([...CONFIG_KEYS].sort()).toEqual(
      [
        'PORT',
        'MONGODB_URI',
        'JWT_ACCESS_SECRET',
        'JWT_ACCESS_TTL',
        'REFRESH_TTL',
        'REFRESH_FAMILY_TTL',
        'REFRESH_GRACE_SECONDS',
        'CSRF_SECRET',
        'LOGIN_THROTTLE_SECRET',
        'APP_URL',
        'LOG_LEVEL',
        'NODE_ENV',
        'COOKIE_SECURE',
        'TRUST_PROXY',
      ].sort(),
    );
  });

  it.each(CONFIG_KEYS)('rechaza el arranque si falta %s (sin valores por defecto)', (key) => {
    expect(problemsFor(withEnv({ [key]: undefined }))).toEqual([`${key}: falta`]);
    expect(problemsFor(withEnv({ [key]: '' }))).toEqual([`${key}: falta`]);
  });

  it.each(['BACKUP_S3_BUCKET', 'BACKUP_AGE_RECIPIENT', 'MONGO_INITDB_ROOT_PASSWORD', 'MONGO_INITDB_DATABASE'])(
    'rechaza la variable prohibida %s (REQ-I03)',
    (key) => {
      const problems = problemsFor(withEnv({ [key]: 'valor-que-no-debe-aparecer-123' }));
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(new RegExp(`^${key}: variable prohibida`));
    },
  );

  it.each(['JWT_ACCESS_SECRET', 'CSRF_SECRET', 'LOGIN_THROTTLE_SECRET'])(
    'rechaza %s con el marcador de ejemplo o con menos de 32 bytes (D-22)',
    (key) => {
      expect(problemsFor(withEnv({ [key]: 'CHANGE_ME' }))).toContain(
        `${key}: contiene el marcador de ejemplo CHANGE_ME`,
      );
      expect(problemsFor(withEnv({ [key]: `CHANGE_ME-${'x'.repeat(40)}` }))).toEqual([
        `${key}: contiene el marcador de ejemplo CHANGE_ME`,
      ]);
      expect(problemsFor(withEnv({ [key]: 'secreto-corto-de-31-bytes-xxxxx' }))).toEqual([
        `${key}: debe medir al menos 32 bytes`,
      ]);
      expect(() => loadConfig(withEnv({ [key]: 'secreto-justo-de-32-bytes-xxxxxx' }))).not.toThrow();
    },
  );

  it('rechaza MONGODB_URI con el marcador de ejemplo, como en backend.env.example', () => {
    expect(problemsFor(withEnv({ MONGODB_URI: 'mongodb://app:CHANGE_ME@mongodb:27017/taskmk' }))).toEqual([
      'MONGODB_URI: contiene el marcador de ejemplo CHANGE_ME',
    ]);
  });

  it.each([
    'postgres://app:secreto-de-prueba@db:5432/taskmk',
    'mongodb://app:secreto-de-prueba@mongodb:27017',
    'mongodb://app:secreto-de-prueba@mongodb:27017/',
    'no-es-una-uri-secreto-de-prueba',
  ])('rechaza MONGODB_URI sin el formato mongodb://…/<bd> sin mostrar el valor', (value) => {
    expect(problemsFor(withEnv({ MONGODB_URI: value }))).toEqual([
      'MONGODB_URI: debe ser un URI mongodb:// con el nombre de la base de datos',
    ]);
  });

  it('exige COOKIE_SECURE=true con NODE_ENV=production', () => {
    expect(problemsFor(withEnv({ NODE_ENV: 'production', COOKIE_SECURE: 'false' }))).toEqual([
      'COOKIE_SECURE: debe ser true con NODE_ENV=production',
    ]);
    // Se informa aunque falten otras variables.
    expect(problemsFor(withEnv({ NODE_ENV: 'production', COOKIE_SECURE: 'false', PORT: undefined }))).toEqual([
      'PORT: falta',
      'COOKIE_SECURE: debe ser true con NODE_ENV=production',
    ]);
    expect(loadConfig(withEnv({ NODE_ENV: 'production', COOKIE_SECURE: 'true' })).cookieSecure).toBe(true);
  });

  it.each(['-1', '1.5', 'true', 'abc', '01', ' 1'])('rechaza TRUST_PROXY=%s: debe ser un entero ≥ 0', (value) => {
    expect(problemsFor(withEnv({ TRUST_PROXY: value }))).toEqual([
      'TRUST_PROXY: debe ser un entero mayor o igual que 0',
    ]);
  });

  it('acepta TRUST_PROXY=0 y TRUST_PROXY=2', () => {
    expect(loadConfig(withEnv({ TRUST_PROXY: '0' })).trustProxy).toBe(0);
    expect(loadConfig(withEnv({ TRUST_PROXY: '2' })).trustProxy).toBe(2);
  });

  it.each([
    ['NODE_ENV', 'staging'],
    ['PORT', '0'],
    ['PORT', '70000'],
    ['JWT_ACCESS_TTL', '15'],
    ['REFRESH_TTL', '7 days'],
    ['REFRESH_GRACE_SECONDS', '-5'],
    ['COOKIE_SECURE', 'yes'],
    ['APP_URL', 'localhost:5173'],
    ['APP_URL', 'https://example.test/app'],
    ['APP_URL', 'ftp://example.test'],
    ['LOG_LEVEL', 'verbose'],
  ])('rechaza %s=%s', (key, value) => {
    const problems = problemsFor(withEnv({ [key]: value }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(new RegExp(`^${key}: `));
  });

  it('acumula todos los problemas en un solo error', () => {
    const problems = problemsFor(
      withEnv({ PORT: undefined, CSRF_SECRET: 'CHANGE_ME', BACKUP_S3_BUCKET: 'bucket-de-prueba', TRUST_PROXY: 'true' }),
    );
    expect(problems).toEqual([
      'BACKUP_S3_BUCKET: variable prohibida en el backend (BACKUP_*, MONGO_INITDB_*)',
      'PORT: falta',
      'CSRF_SECRET: contiene el marcador de ejemplo CHANGE_ME',
      'CSRF_SECRET: debe medir al menos 32 bytes',
      'TRUST_PROXY: debe ser un entero mayor o igual que 0',
    ]);
  });
});
