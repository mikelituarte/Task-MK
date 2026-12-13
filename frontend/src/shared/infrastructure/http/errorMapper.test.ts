import axios from 'axios';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { AppError } from '@/shared/domain';
import { sharedTexts } from '@/shared/ui/texts';

import { parseContract } from './contract';
import { parseRetryAfter, toAppError } from './errorMapper';

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const REQUEST_ID = '00000000-0000-4000-8000-000000000002';
const errorBody = (code: string, message: string, details: unknown[] = []) => ({
  error: { code, message, details, requestId: REQUEST_ID },
});
const html = (status: number, headers: Record<string, string> = {}) =>
  new HttpResponse(`<html><body>${status}</body></html>`, {
    status,
    headers: { 'Content-Type': 'text/html', ...headers },
  });

// Hace una petición real con Axios contra MSW y mapea el error.
async function mapResponse(response: () => Response): Promise<AppError> {
  server.use(http.get('*/api/v1/probe', response));
  const error = await axios.get('/api/v1/probe').then(
    () => {
      throw new Error('se esperaba un error');
    },
    (reason: unknown) => reason,
  );
  return toAppError(error);
}

describe('toAppError', () => {
  it.each([
    [400, 'VALIDATION_ERROR', 'validation'],
    [401, 'UNAUTHENTICATED', 'unauthorized'],
    [401, 'INVALID_CREDENTIALS', 'unauthorized'],
    [403, 'CSRF_INVALID', 'csrf'],
    [403, 'FORBIDDEN', 'forbidden'],
    [404, 'TASK_NOT_FOUND', 'notFound'],
    [409, 'PROJECT_KEY_TAKEN', 'conflict'],
    [413, 'PAYLOAD_TOO_LARGE', 'validation'],
    [422, 'PROJECT_ARCHIVED', 'business'],
    [429, 'RATE_LIMITED', 'rateLimited'],
    [500, 'INTERNAL_ERROR', 'server'],
  ] as const)('%i %s con el formato del backend → %s', async (status, code, kind) => {
    const error = await mapResponse(() => HttpResponse.json(errorBody(code, 'Mensaje del backend'), { status }));

    expect(error).toMatchObject({ kind, status, code, message: 'Mensaje del backend', requestId: REQUEST_ID });
  });

  it('conserva details con field y message', async () => {
    const details = [{ field: 'members.0.role', message: 'Rol no válido' }];
    const error = await mapResponse(() =>
      HttpResponse.json(errorBody('VALIDATION_ERROR', 'Datos no válidos', details), { status: 400 }),
    );

    expect(error.details).toEqual(details);
  });

  it('un 502 con cuerpo HTML da server, no una excepción sin tratar', async () => {
    const error = await mapResponse(() => html(502));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ kind: 'server', status: 502, code: undefined });
    expect(error.message).toBe(sharedTexts.errors.server);
  });

  it.each([503, 504])('%i con HTML de nginx da server', async (status) => {
    expect((await mapResponse(() => html(status))).kind).toBe('server');
  });

  it('413 con HTML de nginx da validation', async () => {
    expect(await mapResponse(() => html(413))).toMatchObject({ kind: 'validation', status: 413 });
  });

  it('429 de nginx sin Retry-After ni JSON da rateLimited sin retryAfter', async () => {
    const error = await mapResponse(() => html(429));

    expect(error).toMatchObject({ kind: 'rateLimited', retryAfter: undefined });
  });

  it('429 con Retry-After conserva el valor en retryAfter', async () => {
    const error = await mapResponse(() =>
      HttpResponse.json(errorBody('RATE_LIMITED', 'Demasiadas peticiones'), {
        status: 429,
        headers: { 'Retry-After': '30' },
      }),
    );

    expect(error).toMatchObject({ kind: 'rateLimited', code: 'RATE_LIMITED', retryAfter: 30 });
  });

  it('sin requestId en el cuerpo usa la cabecera X-Request-Id', async () => {
    const error = await mapResponse(() => html(502, { 'X-Request-Id': REQUEST_ID }));

    expect(error.requestId).toBe(REQUEST_ID);
  });

  it.each([
    ['400 con HTML', () => html(400)],
    ['404 con cuerpo sin el formato', () => HttpResponse.json({ message: 'no' }, { status: 404 })],
    ['403 sin cuerpo', () => new HttpResponse(null, { status: 403 })],
    [
      '422 con details que no es array',
      () => HttpResponse.json({ error: { ...errorBody('X', 'y').error, details: {} } }, { status: 422 }),
    ],
    ['estado fuera del contrato (418)', () => HttpResponse.json(errorBody('TEAPOT', 'Tetera'), { status: 418 })],
  ])('%s da contract', async (_name, response) => {
    const error = await mapResponse(response);

    expect(error.kind).toBe('contract');
    expect(error.message).toBe(sharedTexts.errors.contract);
  });

  it('un error de red da network', async () => {
    const error = await mapResponse(() => HttpResponse.error());

    expect(error).toMatchObject({ kind: 'network', status: undefined });
  });

  it('un error que no es de Axios da contract', () => {
    expect(toAppError(new TypeError('x')).kind).toBe('contract');
  });

  it('un AppError se devuelve tal cual', () => {
    const original = new AppError({ kind: 'business', message: 'x' });

    expect(toAppError(original)).toBe(original);
  });
});

describe('parseRetryAfter', () => {
  it('lee segundos', () => {
    expect(parseRetryAfter('120')).toBe(120);
  });

  it('lee una fecha HTTP relativa a ahora', () => {
    const now = Date.parse('2026-12-13T10:00:00Z');

    expect(parseRetryAfter('Sun, 13 Dec 2026 10:01:00 GMT', now)).toBe(60);
    expect(parseRetryAfter('Sun, 13 Dec 2026 09:00:00 GMT', now)).toBe(0);
  });

  it.each([undefined, '', 'pronto', '-5', 12])('ignora %s', (value) => {
    expect(parseRetryAfter(value)).toBeUndefined();
  });
});

describe('parseContract', () => {
  const schema = z.object({ csrfToken: z.string().min(1) });

  it('devuelve los datos válidos', () => {
    expect(parseContract(schema, { csrfToken: 'a', extra: 1 })).toEqual({ csrfToken: 'a' });
  });

  it('una respuesta que no cumple el esquema lanza AppError contract', () => {
    expect(() => parseContract(schema, { token: 'a' })).toThrow(AppError);
    try {
      parseContract(schema, '<html></html>');
    } catch (error) {
      expect(error).toMatchObject({ kind: 'contract' });
    }
  });
});
