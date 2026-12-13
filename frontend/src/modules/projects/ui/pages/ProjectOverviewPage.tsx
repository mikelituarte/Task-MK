// Página provisional (plan-frontend F3, tarea 3): la sustituye la fase del módulo.
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';

import { projectsTexts } from '../texts';

export function ProjectOverviewPage() {
  return (
    <section>
      <PageHeader title={projectsTexts.overview.title} />
      <EmptyState title={projectsTexts.provisional} />
    </section>
  );
}
