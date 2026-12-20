import type { Request } from 'express';

import type { RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';
import { emptyQuerySchema } from '#src/shared/infrastructure/http/schemas.js';

import type { ChangeTaskStatus } from '#src/modules/tasks/application/ChangeTaskStatus.js';
import type { CreateTask } from '#src/modules/tasks/application/CreateTask.js';
import type { DeleteTask } from '#src/modules/tasks/application/DeleteTask.js';
import type { GetTask } from '#src/modules/tasks/application/GetTask.js';
import type { ListTasks } from '#src/modules/tasks/application/ListTasks.js';
import type { UpdateTask } from '#src/modules/tasks/application/UpdateTask.js';
import { DEFAULT_TASK_SORT, type TaskFilters } from '#src/modules/tasks/domain/ports.js';
import type { TaskChange } from '#src/modules/tasks/domain/Task.js';
import { toTaskDto } from '#src/modules/tasks/infrastructure/http/dto.js';
import { actorOf, auditOf } from '#src/modules/tasks/infrastructure/http/request.js';
import {
  changeTaskStatusBodySchema,
  createTaskBodySchema,
  listTasksQuerySchema,
  projectTasksParamsSchema,
  taskParamsSchema,
  updateTaskBodySchema,
  type ChangeTaskStatusBody,
  type CreateTaskBody,
  type ListTasksQuery,
  type ProjectTasksParams,
  type TaskParams,
  type UpdateTaskBody,
} from '#src/modules/tasks/infrastructure/http/schemas.js';

export const TASK_PATHS = {
  projectTasks: '/api/v1/projects/:projectId/tasks',
  task: '/api/v1/tasks/:taskId',
  status: '/api/v1/tasks/:taskId/status',
} as const;

export interface TaskUseCases {
  createTask: CreateTask;
  listTasks: ListTasks;
  getTask: GetTask;
  updateTask: UpdateTask;
  changeTaskStatus: ChangeTaskStatus;
  deleteTask: DeleteTask;
}

const projectIdOf = (req: Request): string => (req.validated.params as ProjectTasksParams).projectId;
const taskIdOf = (req: Request): string => (req.validated.params as TaskParams).taskId;

/** Copia solo las claves presentes: el caso de uso distingue «no indicado» de `null`. */
const defined = <T extends object>(value: T): Partial<T> =>
  Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as Partial<T>;

/**
 * Rutas de tareas (plan-backend §8.1). Todas exigen sesión, y las mutaciones, CSRF de sesión.
 * Solo el límite general con sesión: §8.5 no fija un límite específico de tareas.
 * Columnas de la matriz: `outsider` es miembro de **otro** proyecto (404 con el mismo cuerpo que
 * un ID inexistente); `member` y `owner` no son autores de la tarea; `author` es un `member` que
 * la creó (`reporterId`).
 */
export const createTaskRoutes = (useCases: TaskUseCases): RouteModule => ({
  name: 'tasks',
  routes: [
    {
      method: 'get',
      path: TASK_PATHS.projectTasks,
      auth: 'session',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 401, outsider: 404, member: 200, owner: 200 },
      schemas: { params: projectTasksParamsSchema, query: listTasksQuerySchema },
      handler: async (req, res) => {
        const query = req.validated.query as ListTasksQuery;
        const filters: TaskFilters = defined({
          status: query.status,
          priority: query.priority,
          type: query.type,
          assigneeId: query.assigneeId,
          q: query.q,
        });
        const result = await useCases.listTasks.execute({
          actorId: actorOf(req),
          projectId: projectIdOf(req),
          query: {
            filters,
            sort: query.sort ?? DEFAULT_TASK_SORT,
            page: { page: query.page, pageSize: query.pageSize },
          },
        });
        res.status(200).json({ data: result.data.map(toTaskDto), meta: result.meta });
      },
    },
    {
      method: 'post',
      path: TASK_PATHS.projectTasks,
      auth: 'session',
      csrf: 'session',
      rateLimit: 'general',
      matrix: { anonymous: 401, outsider: 404, member: 201, owner: 201 },
      jsonBody: true,
      schemas: { params: projectTasksParamsSchema, query: emptyQuerySchema, body: createTaskBodySchema },
      handler: async (req, res) => {
        const body = req.validated.body as CreateTaskBody;
        const task = await useCases.createTask.execute({
          actorId: actorOf(req),
          projectId: projectIdOf(req),
          title: body.title,
          type: body.type,
          ...defined({
            description: body.description,
            priority: body.priority,
            assigneeId: body.assigneeId,
            dueDate: body.dueDate,
            estimate: body.estimate,
          }),
        });
        res.status(201).json(toTaskDto(task));
      },
    },
    {
      method: 'get',
      path: TASK_PATHS.task,
      auth: 'session',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 401, outsider: 404, member: 200, owner: 200, author: 200 },
      schemas: { params: taskParamsSchema, query: emptyQuerySchema },
      handler: async (req, res) => {
        const task = await useCases.getTask.execute({ actorId: actorOf(req), taskId: taskIdOf(req) });
        res.status(200).json(toTaskDto(task));
      },
    },
    {
      method: 'patch',
      path: TASK_PATHS.task,
      auth: 'session',
      csrf: 'session',
      rateLimit: 'general',
      matrix: { anonymous: 401, outsider: 404, member: 200, owner: 200, author: 200 },
      jsonBody: true,
      schemas: { params: taskParamsSchema, query: emptyQuerySchema, body: updateTaskBodySchema },
      handler: async (req, res) => {
        const body = req.validated.body as UpdateTaskBody;
        const change: TaskChange = defined({
          title: body.title,
          description: body.description,
          priority: body.priority,
          type: body.type,
          assigneeId: body.assigneeId,
          dueDate: body.dueDate,
          estimate: body.estimate,
        });
        const task = await useCases.updateTask.execute({ actorId: actorOf(req), taskId: taskIdOf(req), change });
        res.status(200).json(toTaskDto(task));
      },
    },
    {
      method: 'patch',
      path: TASK_PATHS.status,
      auth: 'session',
      csrf: 'session',
      rateLimit: 'general',
      matrix: { anonymous: 401, outsider: 404, member: 200, owner: 200, author: 200 },
      jsonBody: true,
      schemas: { params: taskParamsSchema, query: emptyQuerySchema, body: changeTaskStatusBodySchema },
      handler: async (req, res) => {
        const body = req.validated.body as ChangeTaskStatusBody;
        const task = await useCases.changeTaskStatus.execute({
          actorId: actorOf(req),
          taskId: taskIdOf(req),
          status: body.status,
        });
        res.status(200).json(toTaskDto(task));
      },
    },
    {
      method: 'delete',
      path: TASK_PATHS.task,
      auth: 'session',
      csrf: 'session',
      rateLimit: 'general',
      matrix: { anonymous: 401, outsider: 404, member: 403, owner: 204, author: 204 },
      schemas: { params: taskParamsSchema, query: emptyQuerySchema },
      handler: async (req, res) => {
        await useCases.deleteTask.execute({ actorId: actorOf(req), taskId: taskIdOf(req), audit: auditOf(req) });
        res.status(204).end();
      },
    },
  ],
});
