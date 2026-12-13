// E2E con Playwright (D-25). `make e2e` levanta el stack (Caddy → nginx → backend) y fija las
// variables E2E_*. Specs en e2e/: el humo de CSP (FE-F4) y, en F8, el resto de §6.3.
import { defineConfig, devices } from '@playwright/test';

// Chromium del sistema (vía (a) de FE-F4): el devcontainer no puede descargar el de Playwright,
// que se sirve desde storage.googleapis.com, fuera de la lista de salida. Sin la variable, se usa
// el navegador que instala `npx playwright install chromium` (CI).
const chromiumPath = process.env['E2E_CHROMIUM_PATH'];

export default defineConfig({
  testDir: './e2e',
  // Un solo worker: los límites de tasa son por IP (D-27).
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'https://localhost',
    // Caddy sirve `https://localhost` con su CA interna (`tls internal`), que el navegador no conoce.
    // Solo en E2E se ignoran los errores de certificado; `verify-edge` sí valida la cadena con la CA.
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}),
      },
    },
  ],
});
