import { describe, expect, it } from 'vitest';

import { AppError, type AppErrorKind } from '@/shared/domain';

import { createQueryClient, MAX_QUERY_RETRIES, shouldRetryQuery } from './queryClient';

const error = (kind: AppErrorKind) => new AppError({ kind, message: kind });

describe('QueryClient', () => {
  it.each(['network', 'server'] as const)('reintenta %s', (kind) => {
    expect(shouldRetryQuery(0, error(kind))).toBe(true);
    expect(shouldRetryQuery(MAX_QUERY_RETRIES, error(kind))).toBe(false);
  });

  it.each([
    'unauthorized',
    'forbidden',
    'csrf',
    'notFound',
    'conflict',
    'validation',
    'business',
    'rateLimited',
    'contract',
  ] as const)('no reintenta %s', (kind) => {
    expect(shouldRetryQuery(0, error(kind))).toBe(false);
  });

  it('no reintenta errores que no son AppError', () => {
    expect(shouldRetryQuery(0, new Error('x'))).toBe(false);
  });

  it('usa la política en las consultas y no reintenta mutaciones', () => {
    const client = createQueryClient();

    expect(client.getDefaultOptions().queries?.retry).toBe(shouldRetryQuery);
    expect(client.getDefaultOptions().mutations?.retry).toBe(false);
  });
});
