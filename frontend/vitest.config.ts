import { defineConfig, mergeConfig } from 'vitest/config';

import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    // Entrada ESM (`module`) de las dependencias sin `exports`: la CJS (`main`) haría `require` sin
    // pasar por el alias de react-remove-scroll-bar.
    resolve: { mainFields: ['module', 'jsnext:main', 'jsnext', 'main'] },
    test: {
      environment: 'jsdom',
      setupFiles: ['./vitest.setup.ts'],
      include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.ts'],
      restoreMocks: true,
      // Vite procesa estas dependencias también en los tests, para que se apliquen el plugin de
      // sonner y el sustituto de react-remove-scroll-bar (CSP de estilos, build-plugins/cspStyles.ts).
      server: { deps: { inline: ['sonner', 'radix-ui', /@radix-ui\//u, 'react-remove-scroll'] } },
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.test.{ts,tsx}', 'src/shared/ui/**'],
        reporter: ['text', 'html'],
      },
    },
  }),
);
