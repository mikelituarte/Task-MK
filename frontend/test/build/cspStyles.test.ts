// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { build, type Rolldown } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  REMOVE_SCROLL_BAR_REPLACEMENT,
  SONNER_ENTRY,
  SONNER_STYLES,
  sonnerStylesWithoutInjection,
  stripSonnerInsertCss,
} from '../../build-plugins/cspStyles';

// CSP `style-src 'self'` (D-28): ninguna dependencia crea <style> en tiempo de ejecución.
const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const sonnerEntry = require.resolve('sonner').replace(/index\.js$/u, 'index.mjs');

describe('plugin de sonner', () => {
  it('la ruta de dist/index.mjs de la versión instalada coincide con el filtro', () => {
    expect(SONNER_ENTRY.test(sonnerEntry)).toBe(true);
  });

  it('quita la única llamada a __insertCSS de la versión instalada e importa styles.css', () => {
    const output = stripSonnerInsertCss(readFileSync(sonnerEntry, 'utf8'));
    expect(output.startsWith(`import '${SONNER_STYLES}';\n`)).toBe(true);
    expect(output).not.toMatch(/__insertCSS\("/u);
    expect(output).not.toContain('--toast-icon-margin-start');
  });

  it('también actúa con el id de desarrollo, que lleva ?v=<hash>', () => {
    const plugin = sonnerStylesWithoutInjection();
    const transform = plugin.transform as (code: string, id: string) => { code: string } | null;
    const code = readFileSync(sonnerEntry, 'utf8');
    expect(transform(code, `${sonnerEntry}?v=1234abcd`)?.code).not.toMatch(/__insertCSS\("/u);
    expect(transform(code, '/app/src/main.tsx')).toBeNull();
  });

  it('falla si no hay exactamente una llamada', () => {
    expect(() => stripSonnerInsertCss('export {};')).toThrow(/hay 0/u);
    expect(() => stripSonnerInsertCss('__insertCSS("a");\n__insertCSS("b");')).toThrow(/hay 2/u);
  });
});

describe('build de producción', () => {
  let chunks: Rolldown.OutputChunk[] = [];
  let css = '';
  let moduleIds: string[] = [];

  beforeAll(async () => {
    // Vitest fija NODE_ENV=test, y con él Vite construiría con import.meta.env.DEV verdadero.
    const nodeEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    const result = await build({ root, mode: 'production', logLevel: 'silent', build: { write: false } }).finally(
      () => {
        process.env['NODE_ENV'] = nodeEnv;
      },
    );
    const outputs = (Array.isArray(result) ? result : [result]) as Rolldown.RolldownOutput[];
    const files = outputs.flatMap((output) => output.output);
    chunks = files.filter((file): file is Rolldown.OutputChunk => file.type === 'chunk');
    css = files
      .filter((file): file is Rolldown.OutputAsset => file.type === 'asset' && file.fileName.endsWith('.css'))
      .map((asset) => String(asset.source))
      .join('\n');
    moduleIds = chunks.flatMap((chunk) => chunk.moduleIds);
  }, 60_000);

  it('lleva el CSS de sonner en el CSS del bundle y usa el sustituto de react-remove-scroll-bar', () => {
    expect(css).toContain('[data-sonner-toaster]');
    expect(css).toContain('body[data-scroll-locked] .right-scroll-bar-position');
    expect(chunks.some((chunk) => chunk.code.includes('--toast-icon-margin-start'))).toBe(false);

    expect(moduleIds).toContain(REMOVE_SCROLL_BAR_REPLACEMENT);
    // Del paquete original solo entran sus constantes (nombres de clase que importa react-remove-scroll).
    const original = moduleIds.filter((id) => /[\\/]react-remove-scroll-bar[\\/]/u.test(id));
    expect(original.every((id) => /[\\/]constants\.js$/u.test(id))).toBe(true);
  });

  it('no incluye la página de componentes de desarrollo (/dev/ui)', () => {
    expect(moduleIds.filter((id) => /[\\/]src[\\/]app[\\/]dev[\\/]/u.test(id))).toEqual([]);
    expect(
      chunks.some((chunk) => chunk.code.includes('dev/ui') || chunk.code.includes('Componentes de la interfaz')),
    ).toBe(false);
  });
});
