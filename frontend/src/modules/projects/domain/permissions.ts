// Permisos en la UI (plan-frontend F5, tareas 1 y 5). Solo son comodidad: decide el backend.
import type { Id } from '@/shared/domain';

import type { Project, ProjectMember } from './Project';

export function findMember(project: Project, userId: Id | undefined): ProjectMember | undefined {
  return userId === undefined ? undefined : project.members.find((member) => member.userId === userId);
}

// `owner` según `members[].role`; nunca según `createdBy` (SEC-018).
export function isOwner(project: Project, userId: Id | undefined): boolean {
  return findMember(project, userId)?.role === 'owner';
}

// Un proyecto archivado es de solo lectura (tabla de archivados de plan-frontend §7.3).
export function canWrite(project: Project): boolean {
  return !project.archived;
}
