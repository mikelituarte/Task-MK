// DTO → dominio. `description` vacía y `email` ausente o `null` pasan a `undefined` (D-08): la UI
// solo pinta un email si ha llegado. Los campos se copian uno a uno: lo que el backend añada no
// llega al dominio.
import type { Paginated } from '@/shared/domain';

import type { MyInvitation, Project, ProjectInvitation, ProjectMember } from '../domain';

import type {
  MyInvitationDto,
  MyInvitationPageDto,
  ProjectDto,
  ProjectInvitationDto,
  ProjectInvitationPageDto,
  ProjectMemberDto,
  ProjectPageDto,
} from './dto';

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

export function toProjectInvitation(dto: ProjectInvitationDto): ProjectInvitation {
  return {
    id: dto.id,
    projectId: dto.projectId,
    email: dto.email,
    role: dto.role,
    invitedBy: dto.invitedBy,
    expiresAt: dto.expiresAt,
  };
}

export function toProjectInvitationPage(dto: ProjectInvitationPageDto): Paginated<ProjectInvitation> {
  return { data: dto.data.map(toProjectInvitation), meta: { ...dto.meta } };
}

export function toMyInvitation(dto: MyInvitationDto): MyInvitation {
  return {
    id: dto.id,
    projectId: dto.projectId,
    projectName: dto.projectName,
    role: dto.role,
    invitedByName: dto.invitedByName,
    expiresAt: dto.expiresAt,
  };
}

export function toMyInvitationPage(dto: MyInvitationPageDto): Paginated<MyInvitation> {
  return { data: dto.data.map(toMyInvitation), meta: { ...dto.meta } };
}
