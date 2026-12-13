// @vitest-environment node
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

// `index.html` sin scripts ni estilos inline (plan-frontend F3; D-12; CSP `script-src 'self'` y
// `style-src 'self'`): el tema se aplica en main.tsx, no en un script del documento.
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

describe('index.html', () => {
  it('todos los <script> cargan un fichero (sin contenido inline)', () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/giu)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attributes, body] of scripts) {
      expect(attributes).toMatch(/\bsrc=/u);
      expect(body?.trim()).toBe('');
    }
  });

  it('no tiene <style> ni atributos style ni manejadores on*', () => {
    expect(html).not.toMatch(/<style\b/iu);
    expect(html).not.toMatch(/\sstyle\s*=/iu);
    expect(html).not.toMatch(/\son[a-z]+\s*=/iu);
  });
});
