// Mutaciones del módulo auth (plan-frontend F4, tareas 3, 6 y 7). Ninguna se reintenta sola.
//
// Fin de sesión (logout, cerrar todas las sesiones y baja): `session.end()` dispara la reacción que
// registra `app` (caché vacía, stores reseteados salvo el tema y `/login`).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { ChangePasswordInput, LoginInput, RegisterInput, ResetPasswordInput, User } from '../domain';

import { useAuthDependencies } from './AuthContext';
import { authKeys } from './authKeys';

function useStoreUser(): (user: User) => void {
  const queryClient = useQueryClient();
  return (user) => queryClient.setQueryData(authKeys.me(), user);
}

export function useLogin() {
  const { repository } = useAuthDependencies();
  const storeUser = useStoreUser();
  return useMutation({
    mutationFn: (input: LoginInput) => repository.login(input),
    onSuccess: storeUser,
  });
}

// Email de la invitación (D-01). El token solo vive en el componente y en este cierre; la consulta
// se descarta al desmontar.
export function useRegisterPreview(token: string | null) {
  const { repository } = useAuthDependencies();
  return useQuery({
    queryKey: authKeys.invitePreview(),
    queryFn: () => repository.previewInvite(token ?? ''),
    enabled: token !== null,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useRegister() {
  const { repository } = useAuthDependencies();
  const storeUser = useStoreUser();
  return useMutation({
    mutationFn: (input: RegisterInput) => repository.register(input),
    onSuccess: storeUser,
  });
}

// La limpieza local se hace aunque falle la petición (SEC-001): el logout es idempotente en el
// backend y no debe dejar la sesión a medias en el navegador.
export function useLogout() {
  const { repository, session } = useAuthDependencies();
  return useMutation({
    mutationFn: async () => {
      try {
        await repository.logout();
      } catch {
        // Sin registro: el error no aporta nada al usuario y la sesión local termina igual.
      } finally {
        session.end();
      }
    },
  });
}

// La sesión actual continúa (REQ-A05).
export function useChangePassword() {
  const { repository } = useAuthDependencies();
  return useMutation({ mutationFn: (input: ChangePasswordInput) => repository.changePassword(input) });
}

// No crea sesión (D-21): la página lleva a `/login`.
export function useResetPassword() {
  const { repository } = useAuthDependencies();
  return useMutation({ mutationFn: (input: ResetPasswordInput) => repository.resetPassword(input) });
}

// Incluye la sesión actual (D-20): tras el éxito, flujo de logout.
export function useRevokeAllSessions() {
  const { repository, session } = useAuthDependencies();
  return useMutation({
    mutationFn: async () => {
      await repository.revokeAllSessions();
      session.end();
    },
  });
}

// Baja de cuenta: tras el éxito, flujo de logout. Pendiente de contrastar en H8 (BE-F8).
export function useDeleteAccount() {
  const { repository, session } = useAuthDependencies();
  return useMutation({
    mutationFn: async (currentPassword: string) => {
      await repository.deleteAccount(currentPassword);
      session.end();
    },
  });
}
