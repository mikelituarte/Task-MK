import { Badge } from '@/shared/ui/badge';

import type { ProjectRole } from '../../domain';
import { projectsTexts } from '../texts';

export function RoleBadge({ role }: { readonly role: ProjectRole }) {
  return <Badge variant={role === 'owner' ? 'default' : 'secondary'}>{projectsTexts.roles[role]}</Badge>;
}
