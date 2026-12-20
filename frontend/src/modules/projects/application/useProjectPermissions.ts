// Permisos del usuario actual en un proyecto (plan-frontend F5, tarea 5). Sin usuario confirmado
// (p. ej. `/auth/me` con un error temporal) no se ofrece ninguna acción de `owner`.
import { useSession } from '@/modules/auth';

import { canWrite, findMember, isOwner, type Project, type ProjectRole } from '../domain';

export interface ProjectPermissions {
  readonly role: ProjectRole | undefined;
  readonly isOwner: boolean;
  // El proyecto admite escrituras (no está archivado).
  readonly canWrite: boolean;
}

export function useProjectPermissions(project: Project): ProjectPermissions {
  const { user } = useSession();
  return {
    role: findMember(project, user?.id)?.role,
    isOwner: isOwner(project, user?.id),
    canWrite: canWrite(project),
  };
}
