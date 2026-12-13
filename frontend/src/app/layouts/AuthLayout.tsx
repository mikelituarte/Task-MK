// Layout de las rutas públicas (plan-frontend F3, tarea 4): login, alta y nueva contraseña.
import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';

import { LoadingState } from '@/shared/ui/LoadingState';
import { sharedTexts } from '@/shared/ui/texts';
import { ThemeToggle } from '@/shared/ui/theme/ThemeToggle';

export function AuthLayout() {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex items-center justify-between px-4 py-3">
        <span className="font-semibold">{sharedTexts.appName}</span>
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-16">
        <Suspense fallback={<LoadingState />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
