// Página provisional (plan-frontend F3, tarea 3): la sustituye F7. El detalle de una tarea es una
// ruta anidada que se abre en un panel lateral y mantiene visible la lista (`<Outlet />`).
import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';

import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';

import { tasksTexts } from '../texts';

export function TasksPage() {
  return (
    <section>
      <PageHeader title={tasksTexts.list.title} />
      <EmptyState title={tasksTexts.provisional} />
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </section>
  );
}
