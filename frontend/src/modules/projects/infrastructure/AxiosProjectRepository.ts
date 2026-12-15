// Adaptador HTTP del módulo projects (plan-frontend F5, tarea 2). Valida cada respuesta con Zod
// (`contract` si no cumple).
//
// - Los cuerpos se construyen campo a campo: nunca se reenvía un objeto recibido (REQ-Z03).
// - Un ID con formato distinto de 24 hexadecimales no sale a la red: se responde como el 404 del
//   backend, sin distinguir el motivo (SEC-015), y se evita el 400 de la validación.
import { AppError, type Id } from '@/shared/domain';
import { parseContract, type HttpClient } from '@/shared/infrastructure/http';

import { isResourceId, PROJECT_ERROR_CODES, type ProjectChanges, type ProjectRepository } from '../domain';

import { projectDto, projectPageDto } from './dto';
import { toProject, toProjectPage } from './mappers';

type ProjectsHttp = Pick<HttpClient, 'http'>;

const PROJECTS = '/projects';

function notFound(): AppError {
  return new AppError({
    kind: 'notFound',
    status: 404,
    code: PROJECT_ERROR_CODES.projectNotFound,
    message: 'No encontrado',
  });
}

// Ruta de un proyecto. El ID ya está validado: `encodeURIComponent` es una segunda barrera.
function projectPath(projectId: Id, suffix = ''): string {
  if (!isResourceId(projectId)) {
    throw notFound();
  }
  return `${PROJECTS}/${encodeURIComponent(projectId)}${suffix}`;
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
  };
}
