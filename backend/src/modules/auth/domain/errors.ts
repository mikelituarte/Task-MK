import { DomainError } from '#src/shared/domain/DomainError.js';

/** Login fallido, con un mensaje genérico: no distingue usuario inexistente, bloqueado o contraseña errónea. */
export class InvalidCredentialsError extends DomainError {
  readonly code = 'INVALID_CREDENTIALS';

  constructor() {
    super('Email o contraseña incorrectos');
  }
}

/** Sin sesión válida: refresh desconocido, revocado, caducado o reutilizado, o cuenta inactiva. */
export class UnauthenticatedError extends DomainError {
  readonly code = 'UNAUTHENTICATED';

  constructor() {
    super('Necesitas iniciar sesión');
  }
}

/** Retardo por cuenta en curso (D-28): 429 con `Retry-After`, sin calcular el hash. */
export class LoginThrottledError extends DomainError {
  readonly code = 'RATE_LIMITED';
  override readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super('Demasiados intentos fallidos; inténtalo más tarde');
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Token de alta o recuperación caducado, usado, de otro tipo o desconocido: no se distingue la causa (D-38). */
export class AccountTokenInvalidError extends DomainError {
  readonly code = 'ACCOUNT_TOKEN_INVALID';

  constructor() {
    super('El enlace no es válido o ha caducado');
  }
}

/** Ya existe una cuenta con el email del token de alta. */
export class EmailAlreadyRegisteredError extends DomainError {
  readonly code = 'EMAIL_ALREADY_REGISTERED';

  constructor() {
    super('Ya existe una cuenta con este email');
  }
}

/** Contraseña actual errónea al cambiarla: 422 y no 401, para no disparar un refresh (D-16). */
export class InvalidCurrentPasswordError extends DomainError {
  readonly code = 'INVALID_CURRENT_PASSWORD';

  constructor() {
    super('La contraseña actual no es correcta');
  }
}

export type PasswordPolicyViolation = 'common' | 'matches_email' | 'matches_name';

const POLICY_MESSAGES: Readonly<Record<PasswordPolicyViolation, string>> = {
  common: 'La contraseña es demasiado común',
  matches_email: 'La contraseña no puede coincidir con el email',
  matches_name: 'La contraseña no puede coincidir con el nombre',
};

/** Fallo de la política de contraseñas: 400 `VALIDATION_ERROR` sobre el campo de contraseña (D-05). */
export class PasswordPolicyError extends DomainError {
  readonly code = 'VALIDATION_ERROR';

  constructor(readonly violation: PasswordPolicyViolation) {
    super(POLICY_MESSAGES[violation]);
  }
}

/** Comandos de administración: no existe una cuenta con ese email (o está anonimizada). */
export class UserNotFoundError extends DomainError {
  readonly code = 'USER_NOT_FOUND';

  constructor() {
    super('No existe una cuenta con ese email');
  }
}
