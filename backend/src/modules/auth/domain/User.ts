import type { Id } from '#src/shared/domain/types.js';

/** Cuenta de usuario (plan-backend §4.2). `email` en minúsculas, fijado por la invitación. */
export interface User {
  id: Id;
  email: string;
  name: string;
  /** `null` tras la anonimización (baja). */
  passwordHash: string | null;
  disabledAt: Date | null;
  anonymizedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Vista pública del usuario: `{ id, email, name }` (plan-backend §8.1). */
export interface UserView {
  id: Id;
  email: string;
  name: string;
}

/** Una cuenta bloqueada o anonimizada no puede iniciar sesión, refrescar ni leer `me`. */
export const isActive = (user: User): boolean => user.disabledAt === null && user.anonymizedAt === null;

export const toUserView = (user: User): UserView => ({ id: user.id, email: user.email, name: user.name });

/** Email normalizado: sin espacios alrededor y en minúsculas (compartido con `projects`). */
export { normalizeEmail } from '#src/shared/domain/email.js';

export const NAME_MIN_LENGTH = 2;
export const NAME_MAX_LENGTH = 80;

export interface NewUser {
  email: string;
  name: string;
  passwordHash: string;
  now: Date;
}
