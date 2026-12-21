// Providers de la aplicación (plan-frontend F3, tarea 2): límite de errores global, React Query,
// dependencias de los módulos auth, projects y tasks, estado de sesión, router y toasts. Aquí se registra la reacción a
// «sesión terminada» de F2.
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { RouterProvider, type DataRouter } from 'react-router-dom';

import { PUBLIC_ONLY_PATHS } from '@/app/paths';
import { AuthProvider, createAuthDependencies } from '@/modules/auth';
import { createProjectsDependencies, ProjectsProvider } from '@/modules/projects';
import { createTasksDependencies, TasksProvider } from '@/modules/tasks';
import type { HttpClient } from '@/shared/infrastructure/http';
import { Toaster } from '@/shared/ui/sonner';

import { AppErrorBoundary } from './AppErrorBoundary';
import { registerSessionEndedReaction } from './sessionEnded';
import { SessionStatusProvider } from './sessionStatus';

interface AppProvidersProps {
  router: DataRouter;
  queryClient: QueryClient;
  httpClient: Pick<HttpClient, 'http' | 'startSession' | 'endSession' | 'hasSession' | 'onSessionEnded'>;
}

export function AppProviders({ router, queryClient, httpClient }: AppProvidersProps) {
  const auth = useMemo(() => createAuthDependencies(httpClient), [httpClient]);
  const projects = useMemo(() => createProjectsDependencies(httpClient), [httpClient]);
  const tasks = useMemo(() => createTasksDependencies(httpClient), [httpClient]);

  useEffect(
    () =>
      registerSessionEndedReaction({
        httpClient,
        queryClient,
        navigate: (to) => {
          // En una ruta pública (p. ej. un enlace con token) no se navega: se quedaría sin el token.
          if (!PUBLIC_ONLY_PATHS.includes(router.state.location.pathname)) {
            void router.navigate(to, { replace: true });
          }
        },
      }),
    [httpClient, queryClient, router],
  );

  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider value={auth}>
          <ProjectsProvider value={projects}>
            <TasksProvider value={tasks}>
              <SessionStatusProvider>
                <RouterProvider router={router} />
              </SessionStatusProvider>
            </TasksProvider>
          </ProjectsProvider>
        </AuthProvider>
        <Toaster />
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
