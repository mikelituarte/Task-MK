import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';

import type { ProjectRepository } from '#src/modules/projects/domain/ports.js';
import type { ProjectDetailsChange } from '#src/modules/projects/domain/Project.js';

import type { ProjectAccessGuard } from '#src/modules/projects/application/ProjectAccessGuard.js';
import type { ProjectPresenter, ProjectView } from '#src/modules/projects/application/ProjectPresenter.js';

export interface UpdateProjectInput {
  actorId: Id;
  projectId: Id;
  /** Solo `name` y `description`; cualquier otra clave ya dio 400 en la validación (REQ-Z03). */
  change: ProjectDetailsChange;
  audit: AuditContext;
}

export interface UpdateProjectDependencies {
  projects: ProjectRepository;
  guard: ProjectAccessGuard;
  presenter: ProjectPresenter;
  clock: Clock;
}

/** Intentos ante una carrera (otro `owner` archiva o degrada entre la lectura y la escritura). */
const ATTEMPTS = 2;

/**
 * Edición de `name` y `description` (plan-backend F5, tarea 4): pertenencia (404) → `owner`
 * (403) → no archivado (422). La escritura repite esas condiciones en su filtro, de modo que
 * una carrera no edita un proyecto recién archivado; si no casa, se relee para dar el error.
 */
export class UpdateProject {
  constructor(private readonly deps: UpdateProjectDependencies) {}

  async execute(input: UpdateProjectInput): Promise<ProjectView> {
    const { guard } = this.deps;
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const access = await guard.loadForMember(input.projectId, input.actorId);
      guard.requireOwner(access, input.actorId, input.audit);
      guard.requireWritable(access);
      const updated = await this.deps.projects.updateDetails(
        access.project.id,
        input.actorId,
        input.change,
        this.deps.clock.now(),
      );
      if (updated !== null) {
        return this.deps.presenter.presentOne(updated, input.actorId);
      }
    }
    // El estado ha cambiado dos veces durante la petición: se trata como inexistente.
    throw new Error('UpdateProject: el proyecto cambió durante la edición');
  }
}
