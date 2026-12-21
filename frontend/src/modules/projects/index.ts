// API pública del módulo projects (plan-frontend §3.1). No exporta páginas (D-35) ni componentes: el
// arranque importa este fichero, y todo lo que exporte acabaría en el chunk principal.
//
// Lo que `tasks` (F7) y `app` necesitan: el detalle del proyecto, sus miembros, las comprobaciones de
// rol, el número de invitaciones pendientes (indicador de `AppLayout`), la invalidación del proyecto
// tras un error «desfasado» de `tasks` y la inyección del repositorio.
import type { HttpClient } from '@/shared/infrastructure/http';

import type { ProjectsDependencies } from './application';
import { createAxiosProjectRepository } from './infrastructure';

export type { Project, ProjectMember, ProjectRole } from './domain';
export { canWrite, findMember, isOwner } from './domain';
export {
  invalidateAfterProjectError,
  ProjectsProvider,
  usePendingInvitationsCount,
  useProject,
  useProjectPermissions,
  type ProjectPermissions,
  type ProjectsDependencies,
} from './application';

// Dependencias reales del módulo sobre el cliente HTTP compartido.
export function createProjectsDependencies(client: Pick<HttpClient, 'http'>): ProjectsDependencies {
  return { repository: createAxiosProjectRepository(client) };
}
