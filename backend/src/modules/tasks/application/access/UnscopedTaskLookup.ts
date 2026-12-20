import type { Id } from '#src/shared/domain/types.js';

import type { Task } from '#src/modules/tasks/domain/Task.js';

/**
 * **Puerto interno de `TaskAccessGuard`** (plan-backend §3.6): la única lectura de una tarea por
 * ID sin actor. Devuelve solo tareas no eliminadas. La regla `no-restricted-imports` de
 * `eslint.config.js` impide importarlo fuera del guard, su test, los adaptadores que lo
 * implementan y la composición del módulo: cualquier caso de uso carga tareas por el guard.
 */
export interface UnscopedTaskLookup {
  findNotDeletedById(taskId: Id): Promise<Task | null>;
}
