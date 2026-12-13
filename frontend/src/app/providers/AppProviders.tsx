// Providers de la aplicación (plan-frontend F3, tarea 2): límite de errores global, React Query,
// estado de sesión, router y toasts. Aquí se registra la reacción a «sesión terminada» de F2.
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { RouterProvider, type DataRouter } from 'react-router-dom';

import type { HttpClient } from '@/shared/infrastructure/http';
import { Toaster } from '@/shared/ui/sonner';

import { AppErrorBoundary } from './AppErrorBoundary';
import { registerSessionEndedReaction } from './sessionEnded';
import { SessionStatusProvider } from './sessionStatus';

interface AppProvidersProps {
  router: DataRouter;
  queryClient: QueryClient;
  httpClient: Pick<HttpClient, 'onSessionEnded'>;
}

export function AppProviders({ router, queryClient, httpClient }: AppProvidersProps) {
  useEffect(
    () =>
      registerSessionEndedReaction({
        httpClient,
        queryClient,
        navigate: (to) => void router.navigate(to, { replace: true }),
      }),
    [httpClient, queryClient, router],
  );

  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SessionStatusProvider>
          <RouterProvider router={router} />
        </SessionStatusProvider>
        <Toaster />
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
