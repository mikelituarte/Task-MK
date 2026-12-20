// Mutaciones del proyecto (plan-frontend F5, tareas 3 y 5). Sin actualizaciones optimistas.
//
// - Éxito: el proyecto devuelto se escribe en su detalle y se invalidan las listas.
// - Errores «desfasados»: un 404 (también `MEMBER_NOT_FOUND` o `INVITATION_NOT_FOUND`), un 403
//   `FORBIDDEN` (el rol puede haber cambiado) o un 422 `PROJECT_ARCHIVED` invalidan el detalle; los
//   dos primeros, también las invitaciones del proyecto, y el último, las listas. La UI muestra el
//   mensaje.
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { isAppError, type Id } from '@/shared/domain';

import { PROJECT_ERROR_CODES, type CreateProjectInput, type Project, type ProjectChanges } from '../domain';

import { useProjectsDependencies } from './ProjectsContext';
import { projectKeys } from './projectKeys';

export function storeProject(queryClient: QueryClient, project: Project): Promise<void> {
  queryClient.setQueryData(projectKeys.detail(project.id), project);
  return queryClient.invalidateQueries({ queryKey: projectKeys.lists() });
}

export async function invalidateAfterProjectError(
  queryClient: QueryClient,
  projectId: Id,
  error: unknown,
): Promise<void> {
  if (!isAppError(error)) {
    return;
  }
  const archived = error.code === PROJECT_ERROR_CODES.projectArchived;
  const stale = error.kind === 'notFound' || error.kind === 'forbidden';
  const pending: Promise<void>[] = [];
  if (archived || stale) {
    pending.push(queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }));
  }
  if (stale) {
    pending.push(queryClient.invalidateQueries({ queryKey: projectKeys.invitationsOf(projectId) }));
  }
  if (archived) {
    pending.push(queryClient.invalidateQueries({ queryKey: projectKeys.lists() }));
  }
  await Promise.all(pending);
}

export function useCreateProject() {
  const { repository } = useProjectsDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProjectInput) => repository.create(input),
    onSuccess: (project) => storeProject(queryClient, project),
  });
}

function useProjectMutation<Variables>(projectId: Id, run: (variables: Variables) => Promise<Project>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (project) => storeProject(queryClient, project),
    onError: (error) => invalidateAfterProjectError(queryClient, projectId, error),
  });
}

export function useUpdateProject(projectId: Id) {
  const { repository } = useProjectsDependencies();
  return useProjectMutation(projectId, (changes: ProjectChanges) => repository.update(projectId, changes));
}

export function useArchiveProject(projectId: Id) {
  const { repository } = useProjectsDependencies();
  return useProjectMutation(projectId, () => repository.archive(projectId));
}

export function useUnarchiveProject(projectId: Id) {
  const { repository } = useProjectsDependencies();
  return useProjectMutation(projectId, () => repository.unarchive(projectId));
}
