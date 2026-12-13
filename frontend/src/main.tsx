// Primero: zod sin JIT antes de que se cree ningún esquema (CSP sin `'unsafe-eval'`).
import '@/shared/config/zodConfig';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { AppProviders } from '@/app/providers/AppProviders';
import { createAppRouter } from '@/app/router/routes';
import { httpClient } from '@/shared/infrastructure/http';
import { createQueryClient } from '@/shared/infrastructure/query';
import { initTheme } from '@/shared/ui/theme/themeStore';

import './index.css';

// Tema antes de montar React, sin script inline en index.html (D-12).
initTheme();

const root = document.getElementById('root');
if (!root) {
  throw new Error('No existe el elemento #root');
}

// Arranque: pide el token CSRF (matriz de F2). Si falla, la primera mutación lo vuelve a pedir.
httpClient.start().catch(() => undefined);

const queryClient = createQueryClient();
const router = createAppRouter();

createRoot(root).render(
  <StrictMode>
    <AppProviders router={router} queryClient={queryClient} httpClient={httpClient} />
  </StrictMode>,
);
