// Mutaciones de invitaciones y miembros (plan-frontend F6, tareas 1 a 6). Sin actualizaciones
// optimistas: la caché se actualiza con la respuesta o se invalida.
//
// - Invitar y cancelar invalidan las invitaciones del proyecto. Invitar lo hace siempre igual,
//   exista o no la cuenta (SEC-014).
// - Cambiar el rol escribe el proyecto devuelto (tras `onChanged`); quitar invalida el detalle y las
//   listas.
// - Abandonar quita el proyecto de la caché tras `onLeft` (que navega fuera), para que la página
//   montada no lo vuelva a pedir.
// - Aceptar escribe el proyecto devuelto e invalida las listas y mis invitaciones (y con ellas el
//   indicador); rechazar, mis invitaciones. Un 404 `INVITATION_NOT_FOUND` también las invalida: la
//   invitación ya no está. Un 422 al aceptar no invalida nada: la invitación sigue pendiente.
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { isAppError, type Id } from '@/shared/domain';

import { PROJECT_ERROR_CODES, type InviteMemberInput, type Project, type ProjectRole } from '../domain';

import { invalidateAfterProjectError, storeProject } from './mutations';
import { useProjectsDependencies } from './ProjectsContext';
import { invitationKeys, projectKeys } from './projectKeys';

export function useInviteMember(projectId: Id) {
  const { repository } = useProjectsDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: InviteMemberInput) => repository.invite(projectId, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectKeys.invitationsOf(projectId) }),
    onError: (error) => invalidateAfterProjectError(queryClient, projectId, error),
  });
}

export function useCancelInvitation(projectId: Id) {
  const { repository } = useProjectsDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: Id) => repository.cancelInvitation(projectId, invitationId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectKeys.invitationsOf(projectId) }),
    onError: (error) => invalidateAfterProjectError(queryClient, projectId, error),
  });
}

export interface ChangeMemberRoleInput {
  readonly userId: Id;
  readonly role: ProjectRole;
}

// `onChanged` se llama y se espera antes de escribir el proyecto en la caché: quien se degrada a sí
// mismo sale de los ajustes (la navegación del router es asíncrona) antes de que se pinten como
// «Sin permiso».
export function useChangeMemberRole(
  projectId: Id,
  onChanged?: (project: Project, variables: ChangeMemberRoleInput) => void | Promise<void>,
) {
  const { repository } = useProjectsDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: ChangeMemberRoleInput) => repository.changeMemberRole(projectId, userId, role),
    onSuccess: async (project, variables) => {
      await onChanged?.(project, variables);
      await storeProject(queryClient, project);
    },
    onError: (error) => invalidateAfterProjectError(queryClient, projectId, error),
  });
}

export function useRemoveMember(projectId: Id) {
  const { repository } = useProjectsDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: Id) => repository.removeMember(projectId, userId),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
      ]),
    onError: (error) => invalidateAfterProjectError(queryClient, projectId, error),
  });
}

// `onLeft` se llama antes de limpiar la caché: debe sacar al usuario de las páginas del proyecto.
export function useLeaveProject(projectId: Id, onLeft: () => void) {
  const { repository } = useProjectsDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => repository.leave(projectId),
    onSuccess: () => {
      onLeft();
      queryClient.removeQueries({ queryKey: projectKeys.detail(projectId) });
      queryClient.removeQueries({ queryKey: projectKeys.invitationsOf(projectId) });
      return queryClient.invalidateQueries({ queryKey: projectKeys.lists() });
    },
    onError: (error) => invalidateAfterProjectError(queryClient, projectId, error),
  });
}

function invalidateMine(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: invitationKeys.mine() });
}

function invalidateIfGone(queryClient: QueryClient, error: unknown) {
  return isAppError(error) && error.code === PROJECT_ERROR_CODES.invitationNotFound
    ? invalidateMine(queryClient)
    : Promise.resolve();
}

export function useAcceptInvitation() {
  const { repository } = useProjectsDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: Id) => repository.acceptInvitation(invitationId),
    onSuccess: (project) => Promise.all([storeProject(queryClient, project), invalidateMine(queryClient)]),
    onError: (error) => invalidateIfGone(queryClient, error),
  });
}

export function useDeclineInvitation() {
  const { repository } = useProjectsDependencies();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: Id) => repository.declineInvitation(invitationId),
    onSuccess: () => invalidateMine(queryClient),
    onError: (error) => invalidateIfGone(queryClient, error),
  });
}
