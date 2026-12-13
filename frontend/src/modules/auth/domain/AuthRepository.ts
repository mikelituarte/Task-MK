// Puertos del módulo auth (plan-frontend F4, tarea 1; §3.1). Los implementa `infrastructure` y los
// inyecta un Context: los hooks de `application` no conocen Axios ni el cliente HTTP.
import type { User } from './User';

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export interface RegisterInput {
  readonly token: string;
  readonly name: string;
  readonly password: string;
}

export interface ChangePasswordInput {
  readonly currentPassword: string;
  readonly newPassword: string;
}

export interface ResetPasswordInput {
  readonly token: string;
  readonly password: string;
}

// Todas las operaciones fallan con AppError. Login y registro dejan la sesión iniciada en el
// cliente HTTP (token CSRF vinculado y `hasSession`).
export interface AuthRepository {
  getCurrentUser(): Promise<User>;
  login(input: LoginInput): Promise<User>;
  // Email de una invitación vigente, sin consumirla (D-01).
  previewInvite(token: string): Promise<string>;
  register(input: RegisterInput): Promise<User>;
  logout(): Promise<void>;
  changePassword(input: ChangePasswordInput): Promise<void>;
  // No crea sesión (D-21).
  resetPassword(input: ResetPasswordInput): Promise<void>;
  // Incluye la sesión actual (D-20).
  revokeAllSessions(): Promise<void>;
  // Baja de cuenta. Contrato supuesto de plan-frontend §7.1, pendiente de contrastar en H8 (BE-F8).
  deleteAccount(currentPassword: string): Promise<void>;
}

// Indicador `hasSession` del cliente HTTP y fin de sesión local.
export interface SessionState {
  readonly hasSession: () => boolean;
  // Avisa de cada cambio del indicador. Devuelve la función que retira el aviso.
  readonly subscribe: (listener: () => void) => () => void;
  // Fin de sesión local: `hasSession` a falso, token CSRF anónimo nuevo y la reacción registrada
  // por `app` (caché vacía, stores reseteados salvo el tema y `/login`).
  readonly end: () => void;
}
