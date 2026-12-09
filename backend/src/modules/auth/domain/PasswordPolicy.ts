import { PasswordPolicyError } from '#src/modules/auth/domain/errors.js';
import type { CommonPasswordList } from '#src/modules/auth/domain/ports.js';

/**
 * Política de contraseñas (plan-backend F4, tarea 1; D-05). La longitud (15 a 128, sin reglas
 * de composición) la valida Zod en la ruta. Aquí, lo que depende de datos que no están en el
 * body: no estar en la lista común y no coincidir con el email ni con el nombre, sin distinguir
 * mayúsculas.
 */
export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;

export class PasswordPolicy {
  constructor(private readonly common: CommonPasswordList) {}

  /** Lanza `PasswordPolicyError` (400 `VALIDATION_ERROR`) si la contraseña no se admite. */
  check(password: string, owner: { email: string; name: string }): void {
    const candidate = password.toLowerCase();
    if (candidate === owner.email.toLowerCase()) {
      throw new PasswordPolicyError('matches_email');
    }
    if (candidate === owner.name.trim().toLowerCase()) {
      throw new PasswordPolicyError('matches_name');
    }
    if (this.common.contains(candidate)) {
      throw new PasswordPolicyError('common');
    }
  }
}
