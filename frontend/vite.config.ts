// Configuración de Vite (plan-frontend §7.5).
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import {
  REMOVE_SCROLL_BAR,
  REMOVE_SCROLL_BAR_REPLACEMENT,
  sonnerStylesWithoutInjection,
} from './build-plugins/cspStyles';

// Destino del proxy de /api en desarrollo (D-30). Solo lo lee Node: no llega al cliente,
// porque Vite solo expone variables VITE_* y el MVP no define ninguna.
const apiProxyTarget = process.env['API_PROXY_TARGET'] ?? 'http://backend:3000';

export default defineConfig({
  plugins: [sonnerStylesWithoutInjection(), react(), tailwindcss()],
  resolve: {
    alias: [
      { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
      // Sin <style> en tiempo de ejecución (CSP style-src 'self', D-28): ver build-plugins/cspStyles.ts.
      { find: new RegExp(`^${REMOVE_SCROLL_BAR}$`, 'u'), replacement: REMOVE_SCROLL_BAR_REPLACEMENT },
    ],
  },
  // sonner fuera del pre-bundle de desarrollo, para que el plugin también actúe con `vite dev`.
  optimizeDeps: { exclude: ['sonner'] },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: apiProxyTarget,
        // Añade X-Forwarded-For (y -Host, -Port, -Proto) para que TRUST_PROXY=1 tenga sentido.
        xfwd: true,
        // Sin changeOrigin: el backend recibe el Host del cliente (D-29).
      },
    },
  },
});
