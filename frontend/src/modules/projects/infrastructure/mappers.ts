// DTO → dominio. `description` vacía y `email` ausente o `null` pasan a `undefined` (D-08): la UI
// solo pinta un email si ha llegado.
import type { Paginated } from '@/shared/domain';

import type { Project, ProjectMember } from '../domain';

import type { ProjectDto, ProjectMemberDto, ProjectPageDto } from './dto';

export function toProjectMember(dto: ProjectMemberDto): ProjectMember {
  const member = { userId: dto.userId, name: dto.name, role: dto.role };
  return dto.email ? { ...member, email: dto.email } : member;
}

export function toProject(dto: ProjectDto): Project {
  const project = {
    id: dto.id,
    key: dto.key,
    name: dto.name,
    createdBy: dto.createdBy,
    members: dto.members.map(toProjectMember),
    archived: dto.archived,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
  return dto.description ? { ...project, description: dto.description } : project;
}

export function toProjectPage(dto: ProjectPageDto): Paginated<Project> {
  return { data: dto.data.map(toProject), meta: { ...dto.meta } };
}
