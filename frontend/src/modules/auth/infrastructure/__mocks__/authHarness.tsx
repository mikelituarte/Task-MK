// Arnés de los tests del módulo auth: cliente HTTP real de F2 (sin Web Locks), adaptador real,
// QueryClient de la aplicación y el Context del módulo. Con el backend falso de `authServer.ts`.
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom';
import { vi } from 'vitest';

import { createHttpClient, useSessionStore } from '@/shared/infrastructure/http';
import { createQueryClient } from '@/shared/infrastructure/query';

import { AuthProvider, type AuthDependencies } from '../../application';
import { createAxiosAuthRepository } from '../AxiosAuthRepository';
import { createHttpSessionState } from '../httpSessionState';

export function createAuthHarness(options: { hasSession?: boolean } = {}) {
  useSessionStore.setState({ hasSession: options.hasSession ?? false });
  const httpClient = createHttpClient({ locks: null });
  const deps: AuthDependencies = {
    repository: createAxiosAuthRepository(httpClient),
    session: createHttpSessionState(httpClient),
  };
  const queryClient: QueryClient = createQueryClient();
  // Lo que hace la reacción de `app` a «sesión terminada» que importa aquí: vaciar la caché.
  const sessionEnded = vi.fn(() => queryClient.clear());
  httpClient.onSessionEnded(sessionEnded);

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <AuthProvider value={deps}>{children}</AuthProvider>
      </QueryClientProvider>
    );
  }

  return { httpClient, deps, queryClient, sessionEnded, Wrapper };
}

// Monta unas rutas con el arnés. `extra` se pinta junto al router (p. ej. el Toaster de shared/ui,
// que `infrastructure` no puede importar).
export function renderAuthRoutes(
  routes: RouteObject[],
  initialEntry: string,
  options: { hasSession?: boolean; extra?: ReactNode } = {},
) {
  // jsdom no implementa matchMedia (lo usa el Toaster).
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const harness = createAuthHarness(options);
  const router = createMemoryRouter(routes, { initialEntries: [initialEntry] });
  render(
    <harness.Wrapper>
      <RouterProvider router={router} />
      {options.extra}
    </harness.Wrapper>,
  );
  return { ...harness, router };
}

// Indicador `hasSession` persistido, para los tests de `application` y `ui` (que no importan
// `shared/infrastructure/http`).
export const currentHasSession = (): boolean => useSessionStore.getState().hasSession;
