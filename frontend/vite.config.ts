// Configuración de Vite (plan-frontend §7.5).
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Destino del proxy de /api en desarrollo (D-30). Solo lo lee Node: no llega al cliente,
// porque Vite solo expone variables VITE_* y el MVP no define ninguna.
const apiProxyTarget = process.env['API_PROXY_TARGET'] ?? 'http://backend:3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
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
