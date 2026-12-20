// Query keys del módulo projects (plan-frontend §3.4).
//
// Las invitaciones de un proyecto cuelgan de `['projects', 'invitations']` y no de `detail(id)`:
// invalidar el detalle no las arrastra. Mis invitaciones van aparte (`['invitations', 'mine']`):
// la página 1 la comparten `/invitations` y el indicador de `AppLayout`.
import type { Id } from '@/shared/domain';

export const projectKeys = {
  all: ['projects'] as const,
  lists: () => [...projectKeys.all, 'list'] as const,
  list: (page: number, pageSize: number) => [...projectKeys.lists(), { page, pageSize }] as const,
  details: () => [...projectKeys.all, 'detail'] as const,
  detail: (projectId: Id) => [...projectKeys.details(), projectId] as const,
  invitationsOf: (projectId: Id) => [...projectKeys.all, 'invitations', projectId] as const,
  invitations: (projectId: Id, page: number, pageSize: number) =>
    [...projectKeys.invitationsOf(projectId), { page, pageSize }] as const,
};

export const invitationKeys = {
  mine: () => ['invitations', 'mine'] as const,
  minePage: (page: number, pageSize: number) => [...invitationKeys.mine(), { page, pageSize }] as const,
};
