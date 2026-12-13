import { z } from 'zod';
import { describe, expect, it } from 'vitest';

import './zodConfig';

describe('configuración de zod', () => {
  it('desactiva el compilador JIT para no probar new Function bajo la CSP', () => {
    expect(z.config().jitless).toBe(true);
  });
});
