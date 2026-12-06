/** Códigos de error de la API (plan-backend §8.3). Son contrato con el frontend. */
export const ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  CSRF_INVALID: 403,
  FORBIDDEN: 403,
  PROJECT_NOT_FOUND: 404,
  TASK_NOT_FOUND: 404,
  INVITATION_NOT_FOUND: 404,
  MEMBER_NOT_FOUND: 404,
  NOT_FOUND: 404,
  PROJECT_KEY_TAKEN: 409,
  EMAIL_ALREADY_REGISTERED: 409,
  PAYLOAD_TOO_LARGE: 413,
  PROJECT_ARCHIVED: 422,
  QUOTA_EXCEEDED: 422,
  LAST_OWNER: 422,
  ASSIGNEE_NOT_MEMBER: 422,
  ACCOUNT_TOKEN_INVALID: 422,
  INVALID_CURRENT_PASSWORD: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export const isErrorCode = (code: string): code is ErrorCode => Object.hasOwn(ERROR_STATUS, code);

/** `field` en notación de puntos. `message` en español y nunca con el valor enviado. */
export interface ErrorDetail {
  field: string;
  message: string;
}

export interface ErrorBody {
  error: { code: ErrorCode; message: string; details: ErrorDetail[]; requestId: string };
}

/** Error de la capa HTTP con su código de §8.3. El estado sale siempre de la tabla. */
export class HttpError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: ErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'HttpError';
    this.status = ERROR_STATUS[code];
  }
}
