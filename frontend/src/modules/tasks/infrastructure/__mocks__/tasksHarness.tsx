// Arnés de los tests del módulo tasks: cliente HTTP real de F2 (sin Web Locks) con sesión, el
// adaptador real, el QueryClient de la aplicación y el Context del módulo. Con el backend falso de
// `tasksServer.ts`.
//
// `infrastructure` no puede importar otros módulos (§3.4): los tests de `ui` pasan los providers de
// `auth` y `projects` con `withModules`, construidos sobre el mismo cliente HTTP.
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom';
import { vi } from 'vitest';

import { createHttpClient, useSessionStore, type HttpClient } from '@/shared/infrastructure/http';
import { createQueryClient } from '@/shared/infrastructure/query';

import type { HttpHandler } from 'msw';

import { TasksProvider, useTaskViewStore, type TaskView, type TasksDependencies } from '../../application';
import { createAxiosTaskRepository } from '../AxiosTaskRepository';

import { createTasksServer, PROJECT_ID, requestsOf, searchOf } from './tasksServer';

export type WithModules = (client: HttpClient, children: ReactNode) => ReactNode;

export interface TasksHarnessOptions {
  readonly withModules?: WithModules;
}

export function createTasksHarness(options: TasksHarnessOptions = {}) {
  useSessionStore.setState({ hasSession: true });
  const httpClient = createHttpClient({ locks: null });
  const deps: TasksDependencies = { repository: createAxiosTaskRepository(httpClient) };
  const queryClient: QueryClient = createQueryClient();
  const withModules = options.withModules ?? ((_client: HttpClient, children: ReactNode) => children);

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        {withModules(httpClient, <TasksProvider value={deps}>{children}</TasksProvider>)}
      </QueryClientProvider>
    );
  }

  return { httpClient, deps, queryClient, Wrapper };
}

// Monta unas rutas con el arnés. `extra` se pinta junto al router (p. ej. el Toaster de shared/ui).
export function renderTasksRoutes(
  routes: RouteObject[],
  initialEntry: string,
  options: TasksHarnessOptions & { extra?: ReactNode } = {},
) {
  // jsdom no implementa matchMedia (lo usa el Toaster).
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const harness = createTasksHarness(options);
  const router = createMemoryRouter(routes, { initialEntries: [initialEntry] });
  const view = render(
    <harness.Wrapper>
      <RouterProvider router={router} />
      {options.extra}
    </harness.Wrapper>,
  );
  return { ...harness, router, view };
}

// jsdom no implementa las APIs de puntero ni `scrollIntoView` que usan `Select` y `DropdownMenu` de
// Radix y las acciones de los toasts de sonner.
export function stubPointerApis(): void {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  for (const name of ['hasPointerCapture', 'setPointerCapture', 'releasePointerCapture', 'scrollIntoView']) {
    if (typeof proto[name] !== 'function') {
      proto[name] = () => false;
    }
  }
}

interface TasksScenario {
  readonly server: { use: (...handlers: HttpHandler[]) => void };
  readonly routes: RouteObject[];
  readonly path: string;
  readonly withModules: WithModules;
  readonly extra?: ReactNode;
  readonly initial?: Parameters<typeof createTasksServer>[0];
  readonly view?: TaskView;
}

// Backend falso nuevo, vista inicial (tabla o Kanban) y las rutas montadas en `path`.
export function renderTasksScenario({
  server,
  routes,
  path,
  withModules,
  extra,
  initial = {},
  view = 'table',
}: TasksScenario) {
  useTaskViewStore.setState({ view });
  const backend = createTasksServer(initial);
  server.use(...backend.handlers);
  const rendered = renderTasksRoutes(routes, path, { withModules, extra });
  return { ...rendered, backend };
}

export type TasksBackend = ReturnType<typeof renderTasksScenario>['backend'];

export const tasksPath = (search = '') => `/projects/${PROJECT_ID}/tasks${search}`;
export const taskPath = (taskId: string, search = '') => `/projects/${PROJECT_ID}/tasks/${taskId}${search}`;

export const listSearches = (backend: TasksBackend) => requestsOf(backend, 'list').map((request) => searchOf(request));
export const lastListSearch = (backend: TasksBackend) => listSearches(backend).at(-1) ?? new URLSearchParams();
