// Ajustes vistos por un `member` (D-36): falta de permiso con enlace al resumen.
import { Link } from 'react-router-dom';

import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';

import { projectsTexts } from '../texts';

const texts = projectsTexts.forbidden;

export function ProjectForbidden({ projectId }: { readonly projectId: string }) {
  return (
    <section>
      <PageHeader title={texts.title} />
      <EmptyState
        title={texts.description}
        action={
          <Button asChild variant="outline">
            <Link to={`/projects/${projectId}`}>{texts.back}</Link>
          </Button>
        }
      />
    </section>
  );
}
