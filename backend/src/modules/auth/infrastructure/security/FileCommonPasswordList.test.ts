import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  COMMON_PASSWORDS_FILE,
  FileCommonPasswordList,
} from '#src/modules/auth/infrastructure/security/FileCommonPasswordList.js';

/** SHA-256 documentado en docs/backend/authentication.md: un cambio del fichero debe ser deliberado. */
const EXPECTED_SHA256 = 'cbdc28a68ea4bc20d214755fb333d816c55ceada6cc3da3bd9b70ecea42aead0';

describe('lista local de contraseñas comunes (D-36)', () => {
  const content = readFileSync(COMMON_PASSWORDS_FILE, 'utf8');
  const lines = content.split('\n').filter((line) => line !== '');

  it('es el fichero documentado', () => {
    expect(createHash('sha256').update(content).digest('hex')).toBe(EXPECTED_SHA256);
    expect(lines).toHaveLength(10_898);
  });

  it('cumple el filtrado: 15 a 128 caracteres, minúsculas, sin duplicados y ordenada', () => {
    expect(lines.every((line) => line.length >= 15 && line.length <= 128)).toBe(true);
    expect(lines.every((line) => line === line.toLowerCase())).toBe(true);
    expect(new Set(lines).size).toBe(lines.length);
    expect([...lines].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(lines);
  });

  it('se carga en memoria y responde por pertenencia', () => {
    const list = new FileCommonPasswordList();
    expect(list.size).toBe(10_898);
    expect(list.contains(lines[0] ?? '')).toBe(true);
    expect(list.contains('una-frase-que-no-esta-en-ninguna-lista')).toBe(false);
  });
});
