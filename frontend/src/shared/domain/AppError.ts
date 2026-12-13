// Error único de la aplicación (plan-frontend F2, tarea 1). Lo produce el mapper del cliente HTTP
// a partir del formato único de error del backend, o de lo que llegue si no lo cumple.
//
// No guarda la petición ni la respuesta originales (sin `cause`): la configuración de Axios lleva
// la cabecera `X-CSRF-Token`, y un error que acabe en un log no debe arrastrarla.

export type AppErrorKind =
  | 'network'
  | 'unauthorized'
  | 'forbidden'
  | 'csrf'
  | 'notFound'
  | 'conflict'
  | 'validation'
  | 'business'
  | 'rateLimited'
  | 'server'
  | 'contract';

// Error de un campo: `field` en notación de puntos (`title`, `members.0.role`, `query.page`).
export interface AppErrorDetail {
  readonly field: string;
  readonly message: string;
}

export interface AppErrorInit {
  readonly kind: AppErrorKind;
  readonly message: string;
  readonly status?: number | undefined;
  readonly code?: string | undefined;
  readonly details?: readonly AppErrorDetail[] | undefined;
  readonly requestId?: string | undefined;
  readonly retryAfter?: number | undefined;
}

export class AppError extends Error {
  override readonly name = 'AppError';
  readonly kind: AppErrorKind;
  // Estado HTTP, si hubo respuesta.
  readonly status: number | undefined;
  // `code` del backend (`CSRF_INVALID`, `PROJECT_ARCHIVED`…), si el cuerpo cumplía el contrato.
  readonly code: string | undefined;
  readonly details: readonly AppErrorDetail[];
  readonly requestId: string | undefined;
  // Segundos de `Retry-After`, si la respuesta lo trae.
  readonly retryAfter: number | undefined;

  constructor(init: AppErrorInit) {
    super(init.message);
    this.kind = init.kind;
    this.status = init.status;
    this.code = init.code;
    this.details = init.details ?? [];
    this.requestId = init.requestId;
    this.retryAfter = init.retryAfter;
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}
