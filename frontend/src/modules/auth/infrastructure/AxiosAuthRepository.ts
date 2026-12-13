// Adaptador HTTP del módulo auth (plan-frontend F4, tarea 2). Valida cada respuesta con Zod
// (`contract` si no cumple) y entrega el `csrfToken` de login y registro al cliente HTTP.
//
// Los tokens de los enlaces viajan solo en el cuerpo, nunca en la URL ni en cabeceras (D-01).
import { parseContract, type HttpClient } from '@/shared/infrastructure/http';

import type { AuthRepository } from '../domain';

import { invitePreviewDto, sessionStartDto, userDto } from './dto';
import { toUser } from './mappers';

type AuthHttp = Pick<HttpClient, 'http' | 'startSession'>;

const PATHS = {
  me: '/auth/me',
  login: '/auth/login',
  preview: '/auth/register/preview',
  register: '/auth/register',
  logout: '/auth/logout',
  changePassword: '/auth/password',
  reset: '/auth/password/reset',
  revokeAll: '/auth/sessions/revoke-all',
} as const;

export function createAxiosAuthRepository(client: AuthHttp): AuthRepository {
  const { http } = client;

  const startSession = (data: unknown) => {
    const { user, csrfToken } = parseContract(sessionStartDto, data);
    client.startSession(csrfToken);
    return toUser(user);
  };

  return {
    async getCurrentUser() {
      const response = await http.get<unknown>(PATHS.me);
      return toUser(parseContract(userDto, response.data));
    },
    async login({ email, password }) {
      const response = await http.post<unknown>(PATHS.login, { email, password });
      return startSession(response.data);
    },
    async previewInvite(token) {
      const response = await http.post<unknown>(PATHS.preview, { token });
      return parseContract(invitePreviewDto, response.data).email;
    },
    async register({ token, name, password }) {
      const response = await http.post<unknown>(PATHS.register, { token, name, password });
      return startSession(response.data);
    },
    async logout() {
      await http.post(PATHS.logout);
    },
    async changePassword({ currentPassword, newPassword }) {
      await http.post(PATHS.changePassword, { currentPassword, newPassword });
    },
    async resetPassword({ token, password }) {
      await http.post(PATHS.reset, { token, password });
    },
    async revokeAllSessions() {
      await http.post(PATHS.revokeAll);
    },
    // Pendiente de contrastar en H8: la ruta llega con BE-F8 y aún no está en openapi.yaml.
    async deleteAccount(currentPassword) {
      await http.delete(PATHS.me, { data: { currentPassword } });
    },
  };
}
