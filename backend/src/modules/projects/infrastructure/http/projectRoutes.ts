import type { Request } from 'express';

import type { AuditContext } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';
import { HttpError } from '#src/shared/infrastructure/http/errors/HttpError.js';
import type { RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';
import {
  emptyQuerySchema,
  paginationQuerySchema,
  type PaginationQuery,
} from '#src/shared/infrastructure/http/schemas.js';

import type { CreateProject } from '#src/modules/projects/application/CreateProject.js';
import type { GetProject } from '#src/modules/projects/application/GetProject.js';
import type { ListProjects } from '#src/modules/projects/application/ListProjects.js';
import type { ArchiveProject, UnarchiveProject } from '#src/modules/projects/application/SetProjectArchived.js';
import type { UpdateProject } from '#src/modules/projects/application/UpdateProject.js';
import { toProjectDto } from '#src/modules/projects/infrastructure/http/dto.js';
import {
  createProjectBodySchema,
  projectParamsSchema,
  updateProjectBodySchema,
  type CreateProjectBody,
  type ProjectParams,
  type UpdateProjectBody,
} from '#src/modules/projects/infrastructure/http/schemas.js';

export const PROJECT_PATHS = {
  collection: '/api/v1/projects',
  project: '/api/v1/projects/:projectId',
  archive: '/api/v1/projects/:projectId/archive',
  unarchive: '/api/v1/projects/:projectId/unarchive',
} as const;

export interface ProjectUseCases {
  createProject: CreateProject;
  listProjects: ListProjects;
  getProject: GetProject;
  updateProject: UpdateProject;
  archiveProject: ArchiveProject;
  unarchiveProject: UnarchiveProject;
}

/** Usuario de la sesión. Las rutas exigen sesión: sin actor, 401. */
const actorOf = (req: Request): Id => {
  if (req.actor === undefined) {
    throw new HttpError('UNAUTHENTICATED', 'Necesitas iniciar sesión');
  }
  return req.actor.userId;
};

const auditOf = (req: Request): AuditContext => ({ ip: req.ip ?? null, requestId: req.requestId });

const paramsOf = (req: Request): ProjectParams => req.validated.params as ProjectParams;

/**
 * Rutas de proyectos (plan-backend §8.1; invitaciones y miembros llegan en F6). Todas exigen
 * sesión, y las mutaciones, CSRF de sesión. Solo el límite general con sesión (§8.5).
 * Columnas de la matriz: `outsider` 404 con el mismo cuerpo que un ID inexistente, `member`
 * 403 en las rutas de `owner`.
 */
export const createProjectRoutes = (useCases: ProjectUseCases): RouteModule => ({
  name: 'projects',
  routes: [
    {
      method: 'get',
      path: PROJECT_PATHS.collection,
      auth: 'session',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 401, user: 200 },
      schemas: { query: paginationQuerySchema },
      handler: async (req, res) => {
        const query = req.validated.query as PaginationQuery;
        const result = await useCases.listProjects.execute({ actorId: actorOf(req), page: query });
        res.status(200).json({ data: result.data.map(toProjectDto), meta: result.meta });
      },
    },
    {
      method: 'post',
      path: PROJECT_PATHS.collection,
      auth: 'session',
      csrf: 'session',
      rateLimit: 'general',
      matrix: { anonymous: 401, user: 201 },
      jsonBody: true,
      schemas: { query: emptyQuerySchema, body: createProjectBodySchema },
      handler: async (req, res) => {
        const body = req.validated.body as CreateProjectBody;
        const view = await useCases.createProject.execute({
          actorId: actorOf(req),
          key: body.key,
          name: body.name,
          ...(body.description === undefined ? {} : { description: body.description }),
        });
        res.status(201).json(toProjectDto(view));
      },
    },
    {
      method: 'get',
      path: PROJECT_PATHS.project,
      auth: 'session',
      csrf: 'none',
      rateLimit: 'general',
      matrix: { anonymous: 401, outsider: 404, member: 200, owner: 200 },
      schemas: { params: projectParamsSchema, query: emptyQuerySchema },
      handler: async (req, res) => {
        const view = await useCases.getProject.execute({ actorId: actorOf(req), projectId: paramsOf(req).projectId });
        res.status(200).json(toProjectDto(view));
      },
    },
    {
      method: 'patch',
      path: PROJECT_PATHS.project,
      auth: 'session',
      csrf: 'session',
      rateLimit: 'general',
      matrix: { anonymous: 401, outsider: 404, member: 403, owner: 200 },
      jsonBody: true,
      schemas: { params: projectParamsSchema, query: emptyQuerySchema, body: updateProjectBodySchema },
      handler: async (req, res) => {
        const body = req.validated.body as UpdateProjectBody;
        const view = await useCases.updateProject.execute({
          actorId: actorOf(req),
          projectId: paramsOf(req).projectId,
          change: {
            ...(body.name === undefined ? {} : { name: body.name }),
            ...(body.description === undefined ? {} : { description: body.description }),
          },
          audit: auditOf(req),
        });
        res.status(200).json(toProjectDto(view));
      },
    },
    {
      method: 'post',
      path: PROJECT_PATHS.archive,
      auth: 'session',
      csrf: 'session',
      rateLimit: 'general',
      matrix: { anonymous: 401, outsider: 404, member: 403, owner: 200 },
      schemas: { params: projectParamsSchema, query: emptyQuerySchema },
      handler: async (req, res) => {
        const view = await useCases.archiveProject.execute({
          actorId: actorOf(req),
          projectId: paramsOf(req).projectId,
          audit: auditOf(req),
        });
        res.status(200).json(toProjectDto(view));
      },
    },
    {
      method: 'post',
      path: PROJECT_PATHS.unarchive,
      auth: 'session',
      csrf: 'session',
      rateLimit: 'general',
      matrix: { anonymous: 401, outsider: 404, member: 403, owner: 200 },
      schemas: { params: projectParamsSchema, query: emptyQuerySchema },
      handler: async (req, res) => {
        const view = await useCases.unarchiveProject.execute({
          actorId: actorOf(req),
          projectId: paramsOf(req).projectId,
          audit: auditOf(req),
        });
        res.status(200).json(toProjectDto(view));
      },
    },
  ],
});
