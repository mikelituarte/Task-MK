// Mapper de errores HTTP a AppError (plan-frontend F2, tarea 3; D-16, D-29).
//
// - Con un cuerpo que cumple el formato único del backend, conserva `code`, `message`, `details`
//   y `requestId`.
// - nginx puede responder HTML (o nada) en 413, 429, 502, 503 y 504; con 5xx también puede fallar
//   el backend sin JSON. En 413, 429 y 5xx el cuerpo es opcional: se usa el estado HTTP.
// - En cualquier otro estado, un cuerpo que no cumple el contrato, o un estado que el contrato no
//   contempla, da `contract`.
// - Sin respuesta (red caída, corte, cancelación) da `network`.
import { AxiosHeaders, isAxiosError, type AxiosResponse } from 'axios';
import { z } from 'zod';

import { AppError, type AppErrorKind } from '@/shared/domain';
import { sharedTexts } from '@/shared/ui/texts';

export const CSRF_INVALID_CODE = 'CSRF_INVALID';

// Sin `.strict()`: se toleran campos añadidos (D-08). `code` como texto libre: un código nuevo
// del backend no debe convertir un error conocido en `contract`.
const errorBodySchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string(),
    details: z.array(z.object({ field: z.string(), message: z.string() })),
    requestId: z.string(),
  }),
});

type ErrorBody = z.infer<typeof errorBodySchema>['error'];

const STATUS_KINDS: Readonly<Record<number, AppErrorKind>> = {
  400: 'validation',
  401: 'unauthorized',
  404: 'notFound',
  409: 'conflict',
  // 413 `PAYLOAD_TOO_LARGE`: el cliente ha enviado demasiados datos; se trata como validación.
  413: 'validation',
  422: 'business',
  429: 'rateLimited',
};

function kindFor(status: number, code: string | undefined): AppErrorKind | undefined {
  if (status === 403) {
    return code === CSRF_INVALID_CODE ? 'csrf' : 'forbidden';
  }
  if (status >= 500 && status <= 599) {
    return 'server';
  }
  return STATUS_KINDS[status];
}

// Estados en los que nginx puede responder sin el formato del backend (D-29).
function bodyIsOptional(status: number): boolean {
  return status === 413 || status === 429 || (status >= 500 && status <= 599);
}

export function readErrorBody(data: unknown): ErrorBody | undefined {
  const parsed = errorBodySchema.safeParse(data);
  return parsed.success ? parsed.data.error : undefined;
}

const HTTP_DATE = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/u;

// `Retry-After` en segundos (lo que envía el backend) o como fecha HTTP. Si no es válido, `undefined`.
export function parseRetryAfter(value: unknown, now: number = Date.now()): number | undefined {
  if (typeof value !== 'string' || value.trim() === '') {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  // Fecha HTTP (IMF-fixdate): «Sun, 13 Dec 2026 10:01:00 GMT».
  const date = HTTP_DATE.test(trimmed) ? Date.parse(trimmed) : Number.NaN;
  return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - now) / 1000));
}

function readHeader(response: AxiosResponse, name: string): string | undefined {
  const value = AxiosHeaders.from(response.headers as Record<string, string>).get(name);
  return typeof value === 'string' ? value : undefined;
}

export function contractError(status?: number, requestId?: string): AppError {
  return new AppError({ kind: 'contract', message: sharedTexts.errors.contract, status, requestId });
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (!isAxiosError(error)) {
    return contractError();
  }
  const response = error.response;
  if (!response) {
    return new AppError({ kind: 'network', message: sharedTexts.errors.network });
  }

  const { status } = response;
  const body = readErrorBody(response.data);
  const requestId = body?.requestId ?? readHeader(response, 'x-request-id');
  const kind = kindFor(status, body?.code);
  if (kind === undefined || (body === undefined && !bodyIsOptional(status))) {
    return contractError(status, requestId);
  }
  return new AppError({
    kind,
    status,
    code: body?.code,
    message: body?.message || sharedTexts.errors[kind],
    details: body?.details,
    requestId,
    retryAfter: parseRetryAfter(readHeader(response, 'retry-after')),
  });
}
