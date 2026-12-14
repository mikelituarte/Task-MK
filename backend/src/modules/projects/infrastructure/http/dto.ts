import type { ProjectView } from '#src/modules/projects/application/ProjectPresenter.js';

import type { ProjectDto, ProjectMemberDto } from '#src/modules/projects/infrastructure/http/schemas.js';

/**
 * DTO `Project` campo a campo (plan-backend §8.2, SEC-016): nunca se copia el documento, así
 * que no salen `_id`, `__v` ni campos internos. `email` solo aparece si el presentador lo ha
 * resuelto (actor `owner`); si no, la clave no existe.
 */
export const toProjectDto = ({ project, members }: ProjectView): ProjectDto => ({
  id: project.id,
  key: project.key,
  name: project.name,
  description: project.description,
  createdBy: project.createdBy,
  members: members.map((member): ProjectMemberDto => {
    const dto: ProjectMemberDto = { userId: member.userId, name: member.name, role: member.role };
    if (member.email !== undefined) {
      dto.email = member.email;
    }
    return dto;
  }),
  archived: project.archived,
  createdAt: project.createdAt.toISOString(),
  updatedAt: project.updatedAt.toISOString(),
});
