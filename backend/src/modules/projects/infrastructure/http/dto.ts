import type { MyInvitationView } from '#src/modules/projects/application/MyInvitations.js';
import type { ProjectView } from '#src/modules/projects/application/ProjectPresenter.js';
import type { ProjectInvitation } from '#src/modules/projects/domain/ProjectInvitation.js';

import type {
  MyInvitationDto,
  ProjectDto,
  ProjectInvitationDto,
  ProjectMemberDto,
} from '#src/modules/projects/infrastructure/http/schemas.js';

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

/** DTO `ProjectInvitation` campo a campo (§8.2). Solo lo ve un `owner` del proyecto. */
export const toProjectInvitationDto = (invitation: ProjectInvitation): ProjectInvitationDto => ({
  id: invitation.id,
  projectId: invitation.projectId,
  email: invitation.email,
  role: invitation.role,
  status: invitation.status,
  invitedBy: invitation.invitedBy,
  expiresAt: invitation.expiresAt.toISOString(),
});

/** DTO `MyInvitation` campo a campo (§8.2, `plan-frontend` D-18). */
export const toMyInvitationDto = ({ invitation, invitedByName }: MyInvitationView): MyInvitationDto => ({
  id: invitation.id,
  projectId: invitation.projectId,
  projectName: invitation.projectName,
  role: invitation.role,
  invitedByName,
  expiresAt: invitation.expiresAt.toISOString(),
});
