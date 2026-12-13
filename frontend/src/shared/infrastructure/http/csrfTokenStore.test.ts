import { describe, expect, it, vi } from 'vitest';

import { createCsrfTokenStore } from './csrfTokenStore';

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createCsrfTokenStore', () => {
  it('comparte una sola obtención en curso', async () => {
    const fetchToken = vi.fn(() => Promise.resolve('t1'));
    const store = createCsrfTokenStore(fetchToken);

    await expect(Promise.all([store.ensure(), store.ensure(), store.ensure()])).resolves.toEqual(['t1', 't1', 't1']);
    expect(fetchToken).toHaveBeenCalledTimes(1);
    await expect(store.ensure()).resolves.toBe('t1');
    expect(fetchToken).toHaveBeenCalledTimes(1);
  });

  it('tras un fallo, la siguiente espera vuelve a pedirlo', async () => {
    const fetchToken = vi.fn().mockRejectedValueOnce(new Error('red')).mockResolvedValueOnce('t2');
    const store = createCsrfTokenStore(fetchToken);

    await expect(store.ensure()).rejects.toThrow('red');
    await expect(store.ensure()).resolves.toBe('t2');
  });

  it('renew solo pide otro si el rechazado sigue vigente', async () => {
    const fetchToken = vi.fn().mockResolvedValueOnce('t1').mockResolvedValueOnce('t2');
    const store = createCsrfTokenStore(fetchToken);
    await store.ensure();

    await expect(Promise.all([store.renew('t1'), store.renew('t1')])).resolves.toEqual(['t2', 't2']);
    await expect(store.renew('t1')).resolves.toBe('t2');
    expect(fetchToken).toHaveBeenCalledTimes(2);
  });

  it('set durante una obtención en curso gana al token que llega tarde', async () => {
    const pending = deferred<string>();
    const store = createCsrfTokenStore(() => pending.promise);
    const waiting = store.ensure();

    store.set('vinculado');
    pending.resolve('anonimo');

    await expect(waiting).resolves.toBe('vinculado');
    expect(store.get()).toBe('vinculado');
  });

  it('clear olvida el token', async () => {
    const store = createCsrfTokenStore(() => Promise.resolve('t1'));
    await store.ensure();

    store.clear();

    expect(store.get()).toBeNull();
  });
});
