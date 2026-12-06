import { z } from 'zod';

/**
 * Configuración del backend (plan-backend §8.11). Variables exactas de
 * `infrastructure/env/backend.env.example` más NODE_ENV, COOKIE_SECURE y TRUST_PROXY,
 * que fija `environment:` de Compose (S-03). Todas obligatorias y sin valores por defecto.
 *
 * Ningún mensaje de error incluye el valor recibido: solo el nombre de la variable y
 * el motivo.
 */

export type NodeEnv = 'development' | 'test' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface AppConfig {
  nodeEnv: NodeEnv;
  port: number;
  mongodbUri: string;
  jwtAccessSecret: string;
  jwtAccessTtlSeconds: number;
  refreshTtlSeconds: number;
  refreshFamilyTtlSeconds: number;
  refreshGraceSeconds: number;
  csrfSecret: string;
  loginThrottleSecret: string;
  cookieSecure: boolean;
  /** Origen de la aplicación (`protocolo://host[:puerto]`), sin barra final. */
  appUrl: string;
  logLevel: LogLevel;
  trustProxy: number;
}

export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Configuración inválida:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/** Marcador de los ficheros de ejemplo (D-22). */
export const EXAMPLE_MARKER = 'CHANGE_ME';
export const MIN_SECRET_BYTES = 32;
/** Variables de otros servicios que nunca deben llegar al backend (REQ-I03). */
export const FORBIDDEN_PREFIXES = ['BACKUP_', 'MONGO_INITDB_'] as const;

const SECRET_KEYS = ['JWT_ACCESS_SECRET', 'CSRF_SECRET', 'LOGIN_THROTTLE_SECRET'] as const;
const NODE_ENVS = ['development', 'test', 'production'] as const;
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const DURATION_UNITS: Readonly<Record<string, number>> = { s: 1, m: 60, h: 3600, d: 86_400 };

const nonNegativeInteger = (error: string) =>
  z
    .string()
    .regex(/^(0|[1-9]\d*)$/, { error })
    .transform(Number)
    .refine(Number.isSafeInteger, { error });

const duration = z
  .string()
  .regex(/^[1-9]\d*[smhd]$/, { error: 'debe ser una duración como 15m, 7d o 30s' })
  .transform((value) => Number(value.slice(0, -1)) * (DURATION_UNITS[value.slice(-1)] ?? 0));

const secret = z
  .string()
  .refine((value) => !value.includes(EXAMPLE_MARKER), { error: `contiene el marcador de ejemplo ${EXAMPLE_MARKER}` })
  .refine((value) => Buffer.byteLength(value, 'utf8') >= MIN_SECRET_BYTES, {
    error: `debe medir al menos ${MIN_SECRET_BYTES} bytes`,
  });

const isMongoUriWithDatabase = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === 'mongodb:' && url.hostname !== '' && /^\/[A-Za-z0-9_-]+$/.test(url.pathname);
  } catch {
    return false;
  }
};

const isOriginUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.username === '' &&
      url.password === '' &&
      url.pathname === '/' &&
      url.search === '' &&
      url.hash === ''
    );
  } catch {
    return false;
  }
};

const schema = z.object({
  NODE_ENV: z.enum(NODE_ENVS, { error: 'debe ser development, test o production' }),
  PORT: z
    .string()
    .regex(/^[1-9]\d{0,4}$/, { error: 'debe ser un entero entre 1 y 65535' })
    .transform(Number)
    .refine((port) => port <= 65_535, { error: 'debe ser un entero entre 1 y 65535' }),
  MONGODB_URI: z
    .string()
    .refine((value) => !value.includes(EXAMPLE_MARKER), {
      error: `contiene el marcador de ejemplo ${EXAMPLE_MARKER}`,
      abort: true,
    })
    .refine(isMongoUriWithDatabase, { error: 'debe ser un URI mongodb:// con el nombre de la base de datos' }),
  JWT_ACCESS_SECRET: secret,
  JWT_ACCESS_TTL: duration,
  REFRESH_TTL: duration,
  REFRESH_FAMILY_TTL: duration,
  REFRESH_GRACE_SECONDS: nonNegativeInteger('debe ser un entero mayor o igual que 0'),
  CSRF_SECRET: secret,
  LOGIN_THROTTLE_SECRET: secret,
  COOKIE_SECURE: z.enum(['true', 'false'], { error: 'debe ser true o false' }).transform((value) => value === 'true'),
  APP_URL: z
    .string()
    .refine(isOriginUrl, { error: 'debe ser una URL http(s) con solo protocolo, host y puerto' })
    .transform((value) => new URL(value).origin),
  LOG_LEVEL: z.enum(LOG_LEVELS, { error: `debe ser uno de: ${LOG_LEVELS.join(', ')}` }),
  TRUST_PROXY: nonNegativeInteger('debe ser un entero mayor o igual que 0'),
});

type EnvKey = keyof z.input<typeof schema>;

/** Variables que lee el backend, en el orden de §8.11. */
export const CONFIG_KEYS = Object.keys(schema.shape) as readonly EnvKey[];

export const loadConfig = (env: Readonly<Record<string, string | undefined>>): AppConfig => {
  const problems: string[] = [];

  const forbidden = Object.keys(env)
    .filter((key) => FORBIDDEN_PREFIXES.some((prefix) => key.startsWith(prefix)))
    .sort();
  for (const key of forbidden) {
    problems.push(`${key}: variable prohibida en el backend (${FORBIDDEN_PREFIXES.join('*, ')}*)`);
  }

  const input: Partial<Record<EnvKey, string>> = {};
  for (const key of CONFIG_KEYS) {
    const value = env[key];
    if (value === undefined || value === '') {
      problems.push(`${key}: falta`);
    } else {
      input[key] = value;
    }
  }

  // Se comprueba aparte para que se informe aunque falten otras variables.
  if (input.NODE_ENV === 'production' && input.COOKIE_SECURE !== undefined && input.COOKIE_SECURE !== 'true') {
    problems.push('COOKIE_SECURE: debe ser true con NODE_ENV=production');
  }

  // Solo se validan las presentes: las ausentes ya tienen su error.
  const present = schema.safeParse(input);
  if (!present.success) {
    for (const issue of present.error.issues) {
      const key = String(issue.path[0] ?? '');
      if (input[key as EnvKey] === undefined) {
        continue;
      }
      problems.push(`${key}: ${issue.message}`);
    }
  }

  if (problems.length > 0 || !present.success) {
    throw new ConfigError(problems);
  }

  const parsed = present.data;
  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    mongodbUri: parsed.MONGODB_URI,
    jwtAccessSecret: parsed.JWT_ACCESS_SECRET,
    jwtAccessTtlSeconds: parsed.JWT_ACCESS_TTL,
    refreshTtlSeconds: parsed.REFRESH_TTL,
    refreshFamilyTtlSeconds: parsed.REFRESH_FAMILY_TTL,
    refreshGraceSeconds: parsed.REFRESH_GRACE_SECONDS,
    csrfSecret: parsed.CSRF_SECRET,
    loginThrottleSecret: parsed.LOGIN_THROTTLE_SECRET,
    cookieSecure: parsed.COOKIE_SECURE,
    appUrl: parsed.APP_URL,
    logLevel: parsed.LOG_LEVEL,
    trustProxy: parsed.TRUST_PROXY,
  };
};

/** Nombres de las variables secretas, para documentación y tests. */
export const SECRET_CONFIG_KEYS: readonly EnvKey[] = [...SECRET_KEYS, 'MONGODB_URI'];
