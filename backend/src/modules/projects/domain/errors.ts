import { DomainError } from '#src/shared/domain/DomainError.js';

/**
 * Proyecto inexistente **o** usuario no miembro (§3.6): el mismo error, y por tanto el mismo
 * cuerpo de respuesta, en los dos casos. Así un no miembro no puede saber si el ID existe.
 */
export class ProjectNotFoundError extends DomainError {
  readonly code = 'PROJECT_NOT_FOUND';

  constructor() {
    super('El proyecto no existe');
  }
}

/** Miembro sin el rol necesario (403). Solo tras comprobar la pertenencia. */
export class ForbiddenError extends DomainError {
  readonly code = 'FORBIDDEN';

  constructor() {
    super('No tienes permiso para realizar esta operación');
  }
}

/** Escritura en un proyecto archivado (REQ-Z06, SEC-019). */
export class ProjectArchivedError extends DomainError {
  readonly code = 'PROJECT_ARCHIVED';

  constructor() {
    super('El proyecto está archivado');
  }
}

/** `key` duplicada, detectada por el índice único `projects_key_unique`. */
export class ProjectKeyTakenError extends DomainError {
  readonly code = 'PROJECT_KEY_TAKEN';

  constructor() {
    super('Ya existe un proyecto con esa clave');
  }
}

/** Cuota superada (REQ-Z09, §8.5). */
export class QuotaExceededError extends DomainError {
  readonly code = 'QUOTA_EXCEEDED';

  constructor() {
    super('Has alcanzado el número máximo de proyectos');
  }
}
