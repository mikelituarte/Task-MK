import type { Id } from '#src/shared/domain/types.js';

import type { ProjectAccessGuard } from '#src/modules/projects/application/ProjectAccessGuard.js';
import type { ProjectPresenter, ProjectView } from '#src/modules/projects/application/ProjectPresenter.js';

export interface GetProjectInput {
  actorId: Id;
  projectId: Id;
}

/** Detalle de un proyecto para cualquier miembro, también archivado. */
export class GetProject {
  constructor(
    private readonly guard: ProjectAccessGuard,
    private readonly presenter: ProjectPresenter,
  ) {}

  async execute(input: GetProjectInput): Promise<ProjectView> {
    const { project } = await this.guard.loadForMember(input.projectId, input.actorId);
    return this.presenter.presentOne(project, input.actorId);
  }
}
