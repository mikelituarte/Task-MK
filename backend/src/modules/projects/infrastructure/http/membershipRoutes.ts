import type { Request } from 'express';

import type { RouteDefinition } from '#src/shared/infrastructure/http/routes/manifest.js';
import {
  emptyQuerySchema,
  paginationQuerySchema,
  type PaginationQuery,
} from '#src/shared/infrastructure/http/schemas.js';

import type { InviteMember } from '#src/modules/projects/application/InviteMember.js';
import type { ChangeMemberRole, LeaveProject, RemoveMember } from '#src/modules/projects/application/Members.js';
import type {
  AcceptInvitation,
  DeclineInvitation,
  ListMyInvitations,
} from '#src/modules/projects/application/MyInvitations.js';
import type { CancelInvitation, ListProjectInvitations } from '#src/modules/projects/application/ProjectInvitations.js';
import {
  toMyInvitationDto,
  toProjectDto,
  toProjectInvitationDto,
} from '#src/modules/projects/infrastructure/http/dto.js';
import { actorOf, auditOf } from '#src/modules/projects/infrastructure/http/request.js';
import {
  changeMemberRoleBodySchema,
  invitationParamsSchema,
  inviteMemberBodySchema,
  memberParamsSchema,
  projectInvitationParamsSchema,
  projectParamsSchema,
  type ChangeMemberRoleBody,
  type InvitationParams,
  type InviteMemberBody,
  type MemberParams,
  type ProjectInvitationParams,
  type ProjectParams,
} from '#src/modules/projects/infrastructure/http/schemas.js';

export const MEMBERSHIP_PATHS = {
  projectInvitations: '/api/v1/projects/:projectId/invitations',
  projectInvitation: '/api/v1/projects/:projectId/invitations/:invitationId',
  myInvitations: '/api/v1/invitations',
  accept: '/api/v1/invitations/:invitationId/accept',
  decline: '/api/v1/invitations/:invitationId/decline',
  memberMe: '/api/v1/projects/:projectId/members/me',
  member: '/api/v1/projects/:projectId/members/:userId',
} as const;

export interface MembershipUseCases {
  inviteMember: InviteMember;
  listProjectInvitations: ListProjectInvitations;
  cancelInvitation: CancelInvitation;
  listMyInvitations: ListMyInvitations;
  acceptInvitation: AcceptInvitation;
  declineInvitation: DeclineInvitation;
  changeMemberRole: ChangeMemberRole;
  removeMember: RemoveMember;
  leaveProject: LeaveProject;
}

/** Cuerpo del 202 al invitar: idéntico exista o no la cuenta, y si ya es miembro (D-42). */
const INVITATION_ACCEPTED = { status: 'accepted' } as const;

const params = <T>(req: Request): T => req.validated.params as T;

/**
 * Rutas de invitaciones y miembros (plan-backend §8.1, F6). Todas exigen sesión, y las
 * mutaciones, CSRF de sesión. `POST …/invitations` lleva además el límite `invitations`
 * (20/h por usuario, §8.5). `/members/me` se registra antes que `/members/:userId`.
 */
export const createMembershipRoutes = (useCases: MembershipUseCases): RouteDefinition[] => [
  {
    method: 'post',
    path: MEMBERSHIP_PATHS.projectInvitations,
    auth: 'session',
    csrf: 'session',
    rateLimit: 'invitations',
    matrix: { anonymous: 401, outsider: 404, member: 403, owner: 202 },
    jsonBody: true,
    schemas: { params: projectParamsSchema, query: emptyQuerySchema, body: inviteMemberBodySchema },
    handler: async (req, res) => {
      const body = req.validated.body as InviteMemberBody;
      await useCases.inviteMember.execute({
        actorId: actorOf(req),
        projectId: params<ProjectParams>(req).projectId,
        email: body.email,
        role: body.role,
        audit: auditOf(req),
      });
      res.status(202).json(INVITATION_ACCEPTED);
    },
  },
  {
    method: 'get',
    path: MEMBERSHIP_PATHS.projectInvitations,
    auth: 'session',
    csrf: 'none',
    rateLimit: 'general',
    matrix: { anonymous: 401, outsider: 404, member: 403, owner: 200 },
    schemas: { params: projectParamsSchema, query: paginationQuerySchema },
    handler: async (req, res) => {
      const result = await useCases.listProjectInvitations.execute({
        actorId: actorOf(req),
        projectId: params<ProjectParams>(req).projectId,
        page: req.validated.query as PaginationQuery,
        audit: auditOf(req),
      });
      res.status(200).json({ data: result.data.map(toProjectInvitationDto), meta: result.meta });
    },
  },
  {
    method: 'delete',
    path: MEMBERSHIP_PATHS.projectInvitation,
    auth: 'session',
    csrf: 'session',
    rateLimit: 'general',
    matrix: { anonymous: 401, outsider: 404, member: 403, owner: 204 },
    schemas: { params: projectInvitationParamsSchema, query: emptyQuerySchema },
    handler: async (req, res) => {
      const { projectId, invitationId } = params<ProjectInvitationParams>(req);
      await useCases.cancelInvitation.execute({ actorId: actorOf(req), projectId, invitationId, audit: auditOf(req) });
      res.status(204).end();
    },
  },
  {
    method: 'get',
    path: MEMBERSHIP_PATHS.myInvitations,
    auth: 'session',
    csrf: 'none',
    rateLimit: 'general',
    matrix: { anonymous: 401, user: 200 },
    schemas: { query: paginationQuerySchema },
    handler: async (req, res) => {
      const result = await useCases.listMyInvitations.execute({
        actorId: actorOf(req),
        page: req.validated.query as PaginationQuery,
      });
      res.status(200).json({ data: result.data.map(toMyInvitationDto), meta: result.meta });
    },
  },
  {
    method: 'post',
    path: MEMBERSHIP_PATHS.accept,
    auth: 'session',
    csrf: 'session',
    rateLimit: 'general',
    matrix: { anonymous: 401, user: 404, invitee: 200 },
    schemas: { params: invitationParamsSchema, query: emptyQuerySchema },
    handler: async (req, res) => {
      const view = await useCases.acceptInvitation.execute({
        actorId: actorOf(req),
        invitationId: params<InvitationParams>(req).invitationId,
        audit: auditOf(req),
      });
      res.status(200).json(toProjectDto(view));
    },
  },
  {
    method: 'post',
    path: MEMBERSHIP_PATHS.decline,
    auth: 'session',
    csrf: 'session',
    rateLimit: 'general',
    matrix: { anonymous: 401, user: 404, invitee: 204 },
    schemas: { params: invitationParamsSchema, query: emptyQuerySchema },
    handler: async (req, res) => {
      await useCases.declineInvitation.execute({
        actorId: actorOf(req),
        invitationId: params<InvitationParams>(req).invitationId,
        audit: auditOf(req),
      });
      res.status(204).end();
    },
  },
  {
    // Antes que `/members/:userId` (plan-backend F6, tarea 7).
    method: 'delete',
    path: MEMBERSHIP_PATHS.memberMe,
    auth: 'session',
    csrf: 'session',
    rateLimit: 'general',
    matrix: { anonymous: 401, outsider: 404, member: 204, owner: 422, coOwner: 204 },
    schemas: { params: projectParamsSchema, query: emptyQuerySchema },
    handler: async (req, res) => {
      await useCases.leaveProject.execute({
        actorId: actorOf(req),
        projectId: params<ProjectParams>(req).projectId,
        audit: auditOf(req),
      });
      res.status(204).end();
    },
  },
  {
    method: 'patch',
    path: MEMBERSHIP_PATHS.member,
    auth: 'session',
    csrf: 'session',
    rateLimit: 'general',
    matrix: { anonymous: 401, outsider: 404, member: 403, owner: 200 },
    jsonBody: true,
    schemas: { params: memberParamsSchema, query: emptyQuerySchema, body: changeMemberRoleBodySchema },
    handler: async (req, res) => {
      const { projectId, userId } = params<MemberParams>(req);
      const view = await useCases.changeMemberRole.execute({
        actorId: actorOf(req),
        projectId,
        userId,
        role: (req.validated.body as ChangeMemberRoleBody).role,
        audit: auditOf(req),
      });
      res.status(200).json(toProjectDto(view));
    },
  },
  {
    method: 'delete',
    path: MEMBERSHIP_PATHS.member,
    auth: 'session',
    csrf: 'session',
    rateLimit: 'general',
    matrix: { anonymous: 401, outsider: 404, member: 403, owner: 204 },
    schemas: { params: memberParamsSchema, query: emptyQuerySchema },
    handler: async (req, res) => {
      const { projectId, userId } = params<MemberParams>(req);
      await useCases.removeMember.execute({ actorId: actorOf(req), projectId, userId, audit: auditOf(req) });
      res.status(204).end();
    },
  },
];
