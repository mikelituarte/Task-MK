// Query keys del módulo projects (plan-frontend §3.4).
import type { Id } from '@/shared/domain';

export const projectKeys = {
  all: ['projects'] as const,
  lists: () => [...projectKeys.all, 'list'] as const,
  list: (page: number, pageSize: number) => [...projectKeys.lists(), { page, pageSize }] as const,
  details: () => [...projectKeys.all, 'detail'] as const,
  detail: (projectId: Id) => [...projectKeys.details(), projectId] as const,
};
