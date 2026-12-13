// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

// `index.html` sin scripts ni estilos inline (plan-frontend F3; D-12; CSP `script-src 'self'` y
// `style-src 'self'`): el tema se aplica en main.tsx, no en un script del documento.
//
// Se analiza con un parser HTML (el de jsdom), no con expresiones regulares: interpreta el
// documento igual que un navegador, incluidas variantes como `</script >` o mayúsculas.
// En el entorno jsdom, import.meta.url no es una URL file:, así que se usa la ruta del fichero.
const html = readFileSync(path.join(import.meta.dirname, '../../index.html'), 'utf8');
const doc = new DOMParser().parseFromString(html, 'text/html');
const elements = [...doc.querySelectorAll('*')];

describe('index.html', () => {
  it('todos los <script> cargan un fichero (sin contenido inline)', () => {
    const scripts = [...doc.querySelectorAll('script')];
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) {
      expect(script.getAttribute('src')).toBeTruthy();
      expect(script.textContent.trim()).toBe('');
    }
  });

  it('no tiene <style>, atributos style ni manejadores on*', () => {
    expect(doc.querySelectorAll('style')).toHaveLength(0);
    for (const element of elements) {
      const attributes = [...element.attributes].map((attribute) => attribute.name.toLowerCase());
      expect(attributes.filter((name) => name === 'style' || name.startsWith('on'))).toEqual([]);
    }
  });

  it('no tiene URL con esquemas peligrosos (javascript:, data:, vbscript:) en atributos', () => {
    const dangerousSchemes = ['javascript:', 'data:', 'vbscript:'];
    for (const element of elements) {
      for (const attribute of element.attributes) {
        // El navegador ignora espacios y caracteres de control dentro del esquema.
        const normalized = attribute.value.replace(/[\u0000- ]/gu, '').toLowerCase();
        expect(dangerousSchemes.filter((scheme) => normalized.startsWith(scheme))).toEqual([]);
      }
    }
  });
});
