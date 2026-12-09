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
