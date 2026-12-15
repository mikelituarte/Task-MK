/**
 * Email normalizado: sin espacios alrededor y en minúsculas. Lo comparten `auth` (cuentas,
 * login) y `projects` (invitaciones), para que un mismo email case igual en los dos módulos.
 */
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();
