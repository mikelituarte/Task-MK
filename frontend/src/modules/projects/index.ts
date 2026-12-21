// API pública del módulo projects (plan-frontend §3.1). No exporta páginas (D-35).
//
// Lo que `tasks` (F7) y `app` necesitan: el detalle del proyecto, sus miembros, las comprobaciones de
// rol, el número de invitaciones pendientes (indicador de `AppLayout`) y la inyección del repositorio.
// Para `tasks`, además, la carga del proyecto de la ruta (`ProjectGate`, con «no encontrado» sin
// motivo), el aviso de archivado y la invalidación del proyecto tras un error «desfasado».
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
export { ArchivedNotice } from './ui/components/ArchivedNotice';
export { ProjectGate } from './ui/components/ProjectGate';

// Dependencias reales del módulo sobre el cliente HTTP compartido.
export function createProjectsDependencies(client: Pick<HttpClient, 'http'>): ProjectsDependencies {
  return { repository: createAxiosProjectRepository(client) };
}
