import { randomBytes } from 'node:crypto';

import * as argon2 from 'argon2';

import type { PasswordHasher } from '#src/modules/auth/domain/ports.js';

/**
 * Argon2id (plan-backend F3, tarea 2; D-36). Parámetros fijos como constantes del adaptador:
 * el mínimo de OWASP (m = 19 MiB, t = 2, p = 1). Se medirán en el VPS antes del primer
 * despliegue; si cambian, los hashes antiguos se rehacen en el siguiente login.
 */
export const ARGON2_PARAMETERS = {
  type: argon2.argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
} as const;

/** Máximo de hashes simultáneos; el resto espera en cola (19 MiB cada uno). */
export const MAX_CONCURRENT_HASHES = 4;

/** Funciones de `argon2` que usa el adaptador; inyectables para espiarlas en tests (REQ-A08). */
export interface Argon2Functions {
  hash(password: string, options: typeof ARGON2_PARAMETERS): Promise<string>;
  verify(digest: string, password: string): Promise<boolean>;
  needsRehash(digest: string, options: Omit<typeof ARGON2_PARAMETERS, 'type'>): boolean;
}

const DEFAULT_FUNCTIONS: Argon2Functions = {
  hash: (password, options) => argon2.hash(password, options),
  verify: (digest, password) => argon2.verify(digest, password),
  needsRehash: (digest, options) => argon2.needsRehash(digest, options),
};

/** Cola FIFO con un máximo de tareas en curso. */
class ConcurrencyLimit {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly max: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.running >= this.max) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.running += 1;
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next === undefined) {
        this.running -= 1;
      } else {
        // El hueco pasa directamente a la siguiente tarea.
        next();
      }
    }
  }
}

export class Argon2PasswordHasher implements PasswordHasher {
  private readonly queue = new ConcurrencyLimit(MAX_CONCURRENT_HASHES);

  private constructor(
    private readonly argon: Argon2Functions,
    private dummyHash = '',
  ) {}

  /** Crea el adaptador y el hash ficticio, una vez al arrancar. */
  static async create(argon: Argon2Functions = DEFAULT_FUNCTIONS): Promise<Argon2PasswordHasher> {
    const hasher = new Argon2PasswordHasher(argon);
    hasher.dummyHash = await hasher.hash(randomBytes(32).toString('base64url'));
    return hasher;
  }

  hash(password: string): Promise<string> {
    return this.queue.run(() => this.argon.hash(password, ARGON2_PARAMETERS));
  }

  async verify(password: string, passwordHash: string | null): Promise<boolean> {
    // Sin hash real se verifica contra el ficticio: mismo coste, resultado siempre false.
    const digest = passwordHash ?? this.dummyHash;
    try {
      const valid = await this.queue.run(() => this.argon.verify(digest, password));
      return valid && passwordHash !== null;
    } catch {
      // Hash con formato no válido.
      return false;
    }
  }

  needsRehash(passwordHash: string): boolean {
    const { memoryCost, timeCost, parallelism } = ARGON2_PARAMETERS;
    try {
      return this.argon.needsRehash(passwordHash, { memoryCost, timeCost, parallelism });
    } catch {
      return true;
    }
  }
}
