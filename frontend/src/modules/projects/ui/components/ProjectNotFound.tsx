// «No encontrado» sin indicar el motivo: inexistente y sin acceso se ven igual (SEC-015, REQ-Z01).
import { Link } from 'react-router-dom';

import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';

import { projectsTexts } from '../texts';

const texts = projectsTexts.notFound;

export function ProjectNotFound() {
  return (
    <section>
      <PageHeader title={texts.title} />
      <EmptyState
        title={texts.description}
        action={
          <Button asChild variant="outline">
            <Link to="/projects">{texts.back}</Link>
          </Button>
        }
      />
    </section>
  );
}
