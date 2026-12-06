import { describe, expect, it } from 'vitest';

import { cn } from './utils';

describe('cn', () => {
  it('combina clases y resuelve conflictos de Tailwind a favor de la última', () => {
    expect(cn('px-2 py-1', false && 'hidden', 'px-4')).toBe('py-1 px-4');
  });
});
