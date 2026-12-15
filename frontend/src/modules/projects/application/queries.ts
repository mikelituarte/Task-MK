// Consultas del módulo projects (plan-frontend F5, tarea 3).
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { Id } from '@/shared/domain';

import { useProjectsDependencies } from './ProjectsContext';
import { projectKeys } from './projectKeys';

// Tamaño de página del listado: el valor por defecto del backend. No va en la URL.
export const PROJECTS_PAGE_SIZE = 20;

// 30 segundos: resumen, ajustes y tareas comparten el detalle sin repetir la petición al navegar.
// Se vuelve a pedir al recuperar el foco.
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
