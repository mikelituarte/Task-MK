import type { Id, PageRequest, Paginated } from '#src/shared/domain/types.js';

import type { ProjectRepository } from '#src/modules/projects/domain/ports.js';

import type { ProjectPresenter, ProjectView } from '#src/modules/projects/application/ProjectPresenter.js';

export interface ListProjectsInput {
  actorId: Id;
  page: PageRequest;
}

/**
 * Proyectos del actor (plan-backend F5, tarea 4; `plan-frontend` D-33): solo aquellos donde es
 * miembro, incluidos los archivados y con `members`. Orden `-createdAt` con `-_id` de desempate.
 */
export class ListProjects {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly presenter: ProjectPresenter,
  ) {}

  async execute(input: ListProjectsInput): Promise<Paginated<ProjectView>> {
    const { items, total } = await this.projects.listForMember(input.actorId, input.page);
    return {
      data: await this.presenter.present(items, input.actorId),
      meta: { page: input.page.page, pageSize: input.page.pageSize, total },
    };
  }
}
