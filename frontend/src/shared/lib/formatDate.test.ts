import { describe, expect, it } from 'vitest';

import { formatDate } from './formatDate';

describe('formatDate', () => {
  it('formatea en es-ES', () => {
    expect(formatDate('2026-12-13T00:00:00Z', { dateStyle: 'long', timeZone: 'UTC' })).toBe('13 de diciembre de 2026');
  });

  it('una fecha sin hora (medianoche UTC) no cambia de día con timeZone UTC', () => {
    expect(formatDate(new Date(Date.UTC(2027, 0, 1)), { day: 'numeric', month: 'numeric', timeZone: 'UTC' })).toBe(
      '1/1',
    );
  });

  it('devuelve cadena vacía si la fecha no es válida', () => {
    expect(formatDate('no es una fecha')).toBe('');
  });
});
