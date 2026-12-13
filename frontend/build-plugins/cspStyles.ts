// Ajustes de build para la CSP `style-src 'self'` (D-28, V-01): ninguna dependencia crea elementos
// <style> en tiempo de ejecución. Ver docs/frontend/app-shell.md.
//
// - sonner: su `dist/index.mjs` llama a `__insertCSS("…")` al cargarse. El plugin quita esa
//   llamada e importa en su lugar `sonner/dist/styles.css` (el mismo CSS, publicado por sonner),
//   que acaba en el CSS del bundle. Si la llamada no aparece exactamente una vez, el build falla:
//   una versión nueva de sonner no puede saltarse el ajuste en silencio.
// - react-remove-scroll-bar: `vite.config.ts` lo sustituye por `RemoveScrollBar.tsx` (CSSOM).
import { fileURLToPath } from 'node:url';

import type { Plugin } from 'vite';

export const SONNER_ENTRY = /[\\/]node_modules[\\/]sonner[\\/]dist[\\/]index\.mjs$/u;
export const SONNER_STYLES = 'sonner/dist/styles.css';
const INSERT_CSS_CALL = /__insertCSS\("(?:[^"\\]|\\.)*"\);?/gu;

export const REMOVE_SCROLL_BAR = 'react-remove-scroll-bar';
export const REMOVE_SCROLL_BAR_REPLACEMENT = fileURLToPath(
  new URL('../src/shared/ui/scroll-lock/RemoveScrollBar.tsx', import.meta.url),
);

export function stripSonnerInsertCss(code: string): string {
  const calls = code.match(INSERT_CSS_CALL) ?? [];
  if (calls.length !== 1) {
    throw new Error(
      `sonner: se esperaba una llamada a __insertCSS y hay ${calls.length}. Revisa build-plugins/cspStyles.ts.`,
    );
  }
  return `import '${SONNER_STYLES}';\n${code.replace(INSERT_CSS_CALL, '')}`;
}

export function sonnerStylesWithoutInjection(): Plugin {
  let transformed = false;
  return {
    name: 'taskmk:sonner-styles-without-injection',
    enforce: 'pre',
    transform(code, id) {
      // En desarrollo, Vite añade `?v=<hash>` al id.
      if (!SONNER_ENTRY.test(id.split('?', 1)[0] ?? '')) {
        return null;
      }
      transformed = true;
      return { code: stripSonnerInsertCss(code), map: null };
    },
    generateBundle() {
      // En el build de producción, sonner siempre está en el grafo (Toaster en AppProviders).
      if (!transformed) {
        this.error('sonner no ha pasado por el plugin: ¿ha cambiado la ruta de dist/index.mjs?');
      }
    },
  };
}
