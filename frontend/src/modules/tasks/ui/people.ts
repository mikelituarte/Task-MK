// Nombres de las personas de una tarea, desde `project.members[]` (plan-frontend F7, tarea 5). Un ID
// que ya no está entre los miembros se muestra como «Antiguo miembro» (D-19): no hay endpoint para
// resolverlo.
import { findMember, type Project } from '@/modules/projects';
import type { Id } from '@/shared/domain';

import { tasksTexts } from './texts';

export function personName(project: Project, userId: Id): string {
  return findMember(project, userId)?.name ?? tasksTexts.formerMember;
}

export function assigneeName(project: Project, assigneeId: Id | undefined): string {
  return assigneeId === undefined ? tasksTexts.unassigned : personName(project, assigneeId);
}
