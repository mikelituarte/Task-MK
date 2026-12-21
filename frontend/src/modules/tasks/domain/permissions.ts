// Permisos sobre una tarea (plan-frontend F7, tarea 1). La UI decide qué ofrecer; el backend decide.
import type { Id } from '@/shared/domain';

import type { Task } from './Task';

// Eliminar: el `owner` del proyecto o el autor (`reporterId`). Sin usuario confirmado, nadie.
export function canDeleteTask(task: Pick<Task, 'reporterId'>, userId: Id | undefined, isOwner: boolean): boolean {
  if (userId === undefined) {
    return false;
  }
  return isOwner || task.reporterId === userId;
}
