// Adaptador HTTP del módulo tasks (plan-frontend F7, tarea 2). Valida cada respuesta con Zod
// (`contract` si no cumple).
//
// - Payloads cerrados, construidos campo a campo: el alta y la edición nunca llevan `status`,
//   `projectId`, `reporterId` ni `code`, y `status` va solo por su ruta (REQ-Z03).
// - La query del listado solo lleva claves con valor válido (REQ-Z08): nunca se reenvía la URL.
// - Un ID con formato distinto de 24 hexadecimales no sale a la red: se responde como el 404 del
//   backend, sin distinguir el motivo (SEC-015), y se evita el 400 de la validación.
import { AppError, type Id } from '@/shared/domain';
import { parseContract, type HttpClient } from '@/shared/infrastructure/http';

import {
  isResourceId,
  TASK_ERROR_CODES,
  type CreateTaskInput,
  type TaskChanges,
  type TaskListQuery,
  type TaskRepository,
} from '../domain';

import { taskDto, taskPageDto } from './dto';
import { toTask, toTaskPage } from './mappers';

type TasksHttp = Pick<HttpClient, 'http'>;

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

const projectTasksPath = (projectId: Id) => `/projects/${segment(projectId, TASK_ERROR_CODES.projectNotFound)}/tasks`;
const taskPath = (taskId: Id, suffix = '') => `/tasks/${segment(taskId, TASK_ERROR_CODES.taskNotFound)}${suffix}`;

type Params = Record<string, string | number>;

export function listParams(query: TaskListQuery): Params {
  const params: Params = { page: query.page, pageSize: query.pageSize, sort: query.sort };
  if (query.status !== undefined) {
    params['status'] = query.status;
  }
  if (query.priority !== undefined) {
    params['priority'] = query.priority;
  }
  if (query.type !== undefined) {
    params['type'] = query.type;
  }
  if (query.assigneeId !== undefined) {
    params['assigneeId'] = query.assigneeId;
  }
  if (query.q !== undefined && query.q.trim() !== '') {
    params['q'] = query.q;
  }
  return params;
}

export function createBody(input: CreateTaskInput): Record<string, string | number> {
  const body: Record<string, string | number> = { title: input.title, type: input.type };
  if (input.description !== undefined && input.description !== '') {
    body['description'] = input.description;
  }
  if (input.priority !== undefined) {
    body['priority'] = input.priority;
  }
  if (input.assigneeId !== undefined) {
    body['assigneeId'] = input.assigneeId;
  }
  if (input.dueDate !== undefined) {
    body['dueDate'] = input.dueDate;
  }
  if (input.estimate !== undefined) {
    body['estimate'] = input.estimate;
  }
  return body;
}

export function changesBody(changes: TaskChanges): Record<string, string | number | null> {
  const body: Record<string, string | number | null> = {};
  if (changes.title !== undefined) {
    body['title'] = changes.title;
  }
  if (changes.description !== undefined) {
    body['description'] = changes.description;
  }
  if (changes.priority !== undefined) {
    body['priority'] = changes.priority;
  }
  if (changes.type !== undefined) {
    body['type'] = changes.type;
  }
  if (changes.assigneeId !== undefined) {
    body['assigneeId'] = changes.assigneeId;
  }
  if (changes.dueDate !== undefined) {
    body['dueDate'] = changes.dueDate;
  }
  if (changes.estimate !== undefined) {
    body['estimate'] = changes.estimate;
  }
  return body;
}

export function createAxiosTaskRepository({ http }: TasksHttp): TaskRepository {
  const task = (data: unknown) => toTask(parseContract(taskDto, data));

  return {
    async list(projectId, query) {
      const response = await http.get<unknown>(projectTasksPath(projectId), { params: listParams(query) });
      return toTaskPage(parseContract(taskPageDto, response.data));
    },
    async get(taskId) {
      const response = await http.get<unknown>(taskPath(taskId));
      return task(response.data);
    },
    async create(projectId, input) {
      const response = await http.post<unknown>(projectTasksPath(projectId), createBody(input));
      return task(response.data);
    },
    async update(taskId, changes) {
      const body = changesBody(changes);
      // `{}` da 400: sin cambios no hay petición.
      if (Object.keys(body).length === 0) {
        throw new AppError({ kind: 'validation', message: 'Sin cambios' });
      }
      const response = await http.patch<unknown>(taskPath(taskId), body);
      return task(response.data);
    },
    async changeStatus(taskId, status) {
      const response = await http.patch<unknown>(taskPath(taskId, '/status'), { status });
      return task(response.data);
    },
    async remove(taskId) {
      await http.delete(taskPath(taskId));
    },
  };
}
