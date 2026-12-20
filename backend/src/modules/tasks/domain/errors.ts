import { DomainError } from '#src/shared/domain/DomainError.js';

/**
 * Errores de `tasks` (plan-backend §8.3). `tasks` no importa el interior de `projects` (§3.3,
 * regla 5), así que declara aquí los códigos de proyecto que devuelve.
 */

/** Tarea inexistente, eliminada **o** de un proyecto del que el actor no es miembro (§3.6). */
export class TaskNotFoundError extends DomainError {
  readonly code = 'TASK_NOT_FOUND';

  constructor() {
    super('La tarea no existe');
  }
}

/** Proyecto inexistente o actor no miembro, en las rutas `/projects/:projectId/tasks`. */
export class TaskProjectNotFoundError extends DomainError {
  readonly code = 'PROJECT_NOT_FOUND';

  constructor() {
    super('El proyecto no existe');
  }
}

/** Ni `owner` del proyecto ni autor de la tarea, al eliminarla (403). */
export class TaskForbiddenError extends DomainError {
  readonly code = 'FORBIDDEN';

  constructor() {
    super('No tienes permiso para realizar esta operación');
  }
}

/** Escritura de tareas en un proyecto archivado (REQ-Z06, SEC-019). */
export class TaskProjectArchivedError extends DomainError {
  readonly code = 'PROJECT_ARCHIVED';

  constructor() {
    super('El proyecto está archivado');
  }
}

/** Cuota de 10 000 tareas por proyecto superada (REQ-Z09, D-25). */
export class TaskQuotaExceededError extends DomainError {
  readonly code = 'QUOTA_EXCEEDED';

  constructor() {
    super('El proyecto ha alcanzado el número máximo de tareas');
  }
}

/** `assigneeId` que no es miembro del proyecto (D-34). */
export class AssigneeNotMemberError extends DomainError {
  readonly code = 'ASSIGNEE_NOT_MEMBER';

  constructor() {
    super('La persona asignada no es miembro del proyecto');
  }
}
