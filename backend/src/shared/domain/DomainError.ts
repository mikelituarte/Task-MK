/**
 * Error de dominio con un `code` estable (plan-backend §8.3).
 * El `message` va en español y no incluye datos enviados por el usuario:
 * el manejador de errores lo devuelve tal cual.
 */
export abstract class DomainError extends Error {
  abstract readonly code: string;
  /** Segundos hasta poder repetir; el manejador lo devuelve en `Retry-After` (solo en 429). */
  readonly retryAfterSeconds?: number;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}
