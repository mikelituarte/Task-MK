import type { Clock } from '#src/shared/application/Clock.js';
import type { Id } from '#src/shared/domain/types.js';

import { QuotaExceededError } from '#src/modules/projects/domain/errors.js';
import type { ProjectRepository } from '#src/modules/projects/domain/ports.js';
import { PROJECT_QUOTA } from '#src/modules/projects/domain/Project.js';

import type { ProjectPresenter, ProjectView } from '#src/modules/projects/application/ProjectPresenter.js';

export interface CreateProjectInput {
  actorId: Id;
  key: string;
  name: string;
  description?: string;
}

export interface CreateProjectDependencies {
  projects: ProjectRepository;
  presenter: ProjectPresenter;
  clock: Clock;
  /** Cuota de pertenencias; por defecto 50. Los tests la inyectan más baja. */
  quota?: number;
}

/**
 * Alta de proyecto (plan-backend F5, tarea 3). El creador queda como único `owner`.
 *
 * Cuota de 50 pertenencias sin transacciones (D-25, decisión de BE-F5): se cuenta antes de
 * insertar y se vuelve a contar después. Si tras insertar hay más de la cuota, se borra el
 * proyecto recién creado y se responde 422. Así nunca quedan más de 50: de los proyectos que
 * se conservan, el último en contar ya veía a todos los demás. Con altas simultáneas pueden
 * rechazarse más de las necesarias (fallo seguro); nunca se desborda la cuota.
 */
export class CreateProject {
  private readonly quota: number;

  constructor(private readonly deps: CreateProjectDependencies) {
    this.quota = deps.quota ?? PROJECT_QUOTA;
  }

  async execute(input: CreateProjectInput): Promise<ProjectView> {
    const { projects } = this.deps;
    if ((await projects.countForMember(input.actorId)) >= this.quota) {
      throw new QuotaExceededError();
    }
    // Sin consulta previa de la `key`: el índice único decide (409).
    const project = await projects.insert({
      key: input.key,
      name: input.name,
      description: input.description ?? '',
      createdBy: input.actorId,
      now: this.deps.clock.now(),
    });
    if ((await projects.countForMember(input.actorId)) > this.quota) {
      await projects.deleteCreated(project.id, input.actorId);
      throw new QuotaExceededError();
    }
    return this.deps.presenter.presentOne(project, input.actorId);
  }
}
