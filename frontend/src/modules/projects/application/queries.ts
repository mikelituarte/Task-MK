// Consultas del módulo projects (plan-frontend F5 y F6, tarea 3).
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { Id } from '@/shared/domain';

import { useProjectsDependencies } from './ProjectsContext';
import { invitationKeys, projectKeys } from './projectKeys';

// Tamaño de página del listado: el valor por defecto del backend. No va en la URL.
export const PROJECTS_PAGE_SIZE = 20;

// Invitaciones (las del proyecto y las mías): el máximo del backend (D-18).
export const INVITATIONS_PAGE_SIZE = 100;

// 30 segundos: resumen, ajustes y tareas comparten el detalle sin repetir la petición al navegar.
// Se vuelve a pedir al recuperar el foco. Lo mismo para las invitaciones y el indicador: sin
// intervalo ni tiempo real (plan-frontend F6, tarea 4).
export const PROJECTS_STALE_TIME_MS = 30 * 1000;

export function useProjects(page: number) {
  const { repository } = useProjectsDependencies();
  return useQuery({
    queryKey: projectKeys.list(page, PROJECTS_PAGE_SIZE),
    queryFn: () => repository.list({ page, pageSize: PROJECTS_PAGE_SIZE }),
    staleTime: PROJECTS_STALE_TIME_MS,
    // Al cambiar de página se mantiene la anterior hasta que llega la nueva.
    placeholderData: keepPreviousData,
  });
}

export function useProject(projectId: Id) {
  const { repository } = useProjectsDependencies();
  return useQuery({
    queryKey: projectKeys.detail(projectId),
    queryFn: () => repository.get(projectId),
    staleTime: PROJECTS_STALE_TIME_MS,
  });
}

// Invitaciones pendientes de un proyecto. Solo `owner`: quien no lo es no la activa (`enabled`).
export function useProjectInvitations(projectId: Id, page: number, enabled = true) {
  const { repository } = useProjectsDependencies();
  return useQuery({
    queryKey: projectKeys.invitations(projectId, page, INVITATIONS_PAGE_SIZE),
    queryFn: () => repository.listInvitations(projectId, { page, pageSize: INVITATIONS_PAGE_SIZE }),
    staleTime: PROJECTS_STALE_TIME_MS,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useMyInvitations(page: number) {
  const { repository } = useProjectsDependencies();
  return useQuery({
    queryKey: invitationKeys.minePage(page, INVITATIONS_PAGE_SIZE),
    queryFn: () => repository.listMyInvitations({ page, pageSize: INVITATIONS_PAGE_SIZE }),
    staleTime: PROJECTS_STALE_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

// Número de invitaciones pendientes para el indicador de `AppLayout` (`meta.total`, D-18). Comparte
// la consulta de la primera página de `/invitations`. `undefined` mientras carga o si falla.
export function usePendingInvitationsCount(): number | undefined {
  const { repository } = useProjectsDependencies();
  const query = useQuery({
    queryKey: invitationKeys.minePage(1, INVITATIONS_PAGE_SIZE),
    queryFn: () => repository.listMyInvitations({ page: 1, pageSize: INVITATIONS_PAGE_SIZE }),
    staleTime: PROJECTS_STALE_TIME_MS,
    select: (page) => page.meta.total,
  });
  return query.data;
}
