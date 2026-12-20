// Arnés de los tests del módulo projects: cliente HTTP real de F2 (sin Web Locks) con sesión, el
// adaptador real, el QueryClient de la aplicación y el Context del módulo. Con el backend falso de
// `projectsServer.ts`.
//
// `infrastructure` no puede importar otros módulos (§3.4): las páginas, que necesitan la sesión de
// `auth`, pasan su provider con `withAuth`, construido sobre el mismo cliente HTTP.
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom';
import { vi } from 'vitest';

import { createHttpClient, useSessionStore, type HttpClient } from '@/shared/infrastructure/http';
import { createQueryClient } from '@/shared/infrastructure/query';

import { ProjectsProvider, type ProjectsDependencies } from '../../application';
import { createAxiosProjectRepository } from '../AxiosProjectRepository';

export type WithAuth = (client: HttpClient, children: ReactNode) => ReactNode;

export interface ProjectsHarnessOptions {
  readonly withAuth?: WithAuth;
}

export function createProjectsHarness(options: ProjectsHarnessOptions = {}) {
  useSessionStore.setState({ hasSession: true });
  const httpClient = createHttpClient({ locks: null });
  const deps: ProjectsDependencies = { repository: createAxiosProjectRepository(httpClient) };
  const queryClient: QueryClient = createQueryClient();
  const withAuth = options.withAuth ?? ((_client: HttpClient, children: ReactNode) => children);

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        {withAuth(httpClient, <ProjectsProvider value={deps}>{children}</ProjectsProvider>)}
      </QueryClientProvider>
    );
  }

  return { httpClient, deps, queryClient, Wrapper };
}

// Monta unas rutas con el arnés. `extra` se pinta junto al router (p. ej. el Toaster de shared/ui).
export function renderProjectsRoutes(
  routes: RouteObject[],
  initialEntry: string,
  options: ProjectsHarnessOptions & { extra?: ReactNode } = {},
) {
  // jsdom no implementa matchMedia (lo usa el Toaster).
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const harness = createProjectsHarness(options);
  const router = createMemoryRouter(routes, { initialEntries: [initialEntry] });
  const view = render(
    <harness.Wrapper>
      <RouterProvider router={router} />
      {options.extra}
    </harness.Wrapper>,
  );
  return { ...harness, router, view };
}

// jsdom no implementa las APIs de puntero ni `scrollIntoView` que usa el `Select` de Radix.
export function stubPointerApis(): void {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  for (const name of ['hasPointerCapture', 'setPointerCapture', 'releasePointerCapture', 'scrollIntoView']) {
    if (typeof proto[name] !== 'function') {
      proto[name] = () => false;
    }
  }
}
