import { ArchiveIcon } from 'lucide-react';

import { Badge } from '@/shared/ui/badge';

import { projectsTexts } from '../texts';

export function ArchivedBadge() {
  return (
    <Badge variant="outline">
      <ArchiveIcon aria-hidden="true" />
      {projectsTexts.archivedBadge}
    </Badge>
  );
}
