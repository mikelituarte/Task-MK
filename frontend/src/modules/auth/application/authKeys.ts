// Query keys del módulo auth (plan-frontend §3.4). El token de un enlace nunca forma parte de una
// clave: viviría en la caché fuera del componente.
export const authKeys = {
  all: ['auth'] as const,
  me: () => [...authKeys.all, 'me'] as const,
  invitePreview: () => [...authKeys.all, 'invitePreview'] as const,
};
