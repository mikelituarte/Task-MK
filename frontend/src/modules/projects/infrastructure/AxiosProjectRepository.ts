// Adaptador HTTP del módulo projects (plan-frontend F5 y F6, tarea 2). Valida cada respuesta con Zod
// (`contract` si no cumple).
//
// - Los cuerpos se construyen campo a campo: nunca se reenvía un objeto recibido (REQ-Z03).
// - Un ID con formato distinto de 24 hexadecimales no sale a la red: se responde como el 404 del
//   backend, sin distinguir el motivo (SEC-015), y se evita el 400 de la validación.
// - El email invitado solo viaja en el cuerpo de la petición: no se registra ni se guarda.
import { AppError, type Id } from '@/shared/domain';
import { parseContract, type HttpClient } from '@/shared/infrastructure/http';

import { isResourceId, PROJECT_ERROR_CODES, type ProjectChanges, type ProjectRepository } from '../domain';

import {
  invitationAcceptedDto,
  myInvitationPageDto,
  projectDto,
  projectInvitationPageDto,
  projectPageDto,
} from './dto';
import { toMyInvitationPage, toProject, toProjectInvitationPage, toProjectPage } from './mappers';

type ProjectsHttp = Pick<HttpClient, 'http'>;

const PROJECTS = '/projects';
const INVITATIONS = '/invitations';

function notFound(code: string): AppError {
  return new AppError({ kind: 'notFound', status: 404, code, message: 'No encontrado' });
}

// Segmento de ruta con un ID ya validado: `encodeURIComponent` es una segunda barrera.
function segment(value: Id, code: string): string {
  if (!isResourceId(value)) {
    throw notFound(code);
  }
  return encodeURIComponent(value);
}

function projectPath(projectId: Id, suffix = ''): string {
  return `${PROJECTS}/${segment(projectId, PROJECT_ERROR_CODES.projectNotFound)}${suffix}`;
}

function invitationSegment(invitationId: Id): string {
  return segment(invitationId, PROJECT_ERROR_CODES.invitationNotFound);
}

function memberSegment(userId: Id): string {
  return segment(userId, PROJECT_ERROR_CODES.memberNotFound);
}

function changesBody(changes: ProjectChanges): Record<string, string> {
  const body: Record<string, string> = {};
  if (changes.name !== undefined) {
    body['name'] = changes.name;
  }
  if (changes.description !== undefined) {
    body['description'] = changes.description;
  }
  return body;
}

export function createAxiosProjectRepository({ http }: ProjectsHttp): ProjectRepository {
  const project = (data: unknown) => toProject(parseContract(projectDto, data));

  return {
    async list({ page, pageSize }) {
      const response = await http.get<unknown>(PROJECTS, { params: { page, pageSize } });
      return toProjectPage(parseContract(projectPageDto, response.data));
    },
    async get(projectId) {
      const response = await http.get<unknown>(projectPath(projectId));
      return project(response.data);
    },
    async create({ key, name, description }) {
      const body = description === undefined ? { key, name } : { key, name, description };
      const response = await http.post<unknown>(PROJECTS, body);
      return project(response.data);
    },
    async update(projectId, changes) {
      const response = await http.patch<unknown>(projectPath(projectId), changesBody(changes));
      return project(response.data);
    },
    async archive(projectId) {
      const response = await http.post<unknown>(projectPath(projectId, '/archive'));
      return project(response.data);
    },
    async unarchive(projectId) {
      const response = await http.post<unknown>(projectPath(projectId, '/unarchive'));
      return project(response.data);
    },

    async invite(projectId, { email, role }) {
      const response = await http.post<unknown>(projectPath(projectId, '/invitations'), { email, role });
      parseContract(invitationAcceptedDto, response.data);
    },
    async listInvitations(projectId, { page, pageSize }) {
      const response = await http.get<unknown>(projectPath(projectId, '/invitations'), {
        params: { page, pageSize },
      });
      return toProjectInvitationPage(parseContract(projectInvitationPageDto, response.data));
    },
    async cancelInvitation(projectId, invitationId) {
      await http.delete(projectPath(projectId, `/invitations/${invitationSegment(invitationId)}`));
    },

    async listMyInvitations({ page, pageSize }) {
      const response = await http.get<unknown>(INVITATIONS, { params: { page, pageSize } });
      return toMyInvitationPage(parseContract(myInvitationPageDto, response.data));
    },
    async acceptInvitation(invitationId) {
      const response = await http.post<unknown>(`${INVITATIONS}/${invitationSegment(invitationId)}/accept`);
      return project(response.data);
    },
    async declineInvitation(invitationId) {
      await http.post(`${INVITATIONS}/${invitationSegment(invitationId)}/decline`);
    },

    async changeMemberRole(projectId, userId, role) {
      const response = await http.patch<unknown>(projectPath(projectId, `/members/${memberSegment(userId)}`), {
        role,
      });
      return project(response.data);
    },
    async removeMember(projectId, userId) {
      await http.delete(projectPath(projectId, `/members/${memberSegment(userId)}`));
    },
    async leave(projectId) {
      await http.delete(projectPath(projectId, '/members/me'));
    },
  };
}
