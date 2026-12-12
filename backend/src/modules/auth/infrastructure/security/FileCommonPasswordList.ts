import { readFileSync } from 'node:fs';

import type { CommonPasswordList } from '#src/modules/auth/domain/ports.js';

/**
 * Lista local de contraseñas comunes (D-36): `backend/data/common-passwords.txt`, una por
 * línea, en minúsculas, de 15 a 128 caracteres y sin duplicados. Origen, licencia y filtrado
 * en docs/backend/authentication.md. Se lee una vez al arrancar.
 *
 * La ruta es relativa a este fichero y vale igual desde `src/` (tests, desarrollo) que desde
 * `dist/` (imagen `prod`): ambos están a la misma profundidad respecto a `data/`.
 */
export const COMMON_PASSWORDS_FILE = new URL('../../../../../data/common-passwords.txt', import.meta.url);

export class FileCommonPasswordList implements CommonPasswordList {
  private readonly passwords: ReadonlySet<string>;

  constructor(file: URL = COMMON_PASSWORDS_FILE) {
    const lines = readFileSync(file, 'utf8').split('\n');
    this.passwords = new Set(lines.filter((line) => line !== ''));
  }

  get size(): number {
    return this.passwords.size;
  }

  contains(password: string): boolean {
    return this.passwords.has(password);
  }
}
