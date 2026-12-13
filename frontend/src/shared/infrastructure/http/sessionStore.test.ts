import { afterEach, describe, expect, it } from 'vitest';

import { persistedSessionFlag, SESSION_STORAGE_KEY, useSessionStore } from './sessionStore';

afterEach(() => {
  useSessionStore.setState({ hasSession: false });
  useSessionStore.persist.clearStorage();
});

describe('hasSession', () => {
  it('empieza en falso', () => {
    expect(persistedSessionFlag.get()).toBe(false);
  });

  it('se persiste solo como booleano, sin datos del usuario ni tokens', async () => {
    persistedSessionFlag.set(true);

    const stored = await useSessionStore.persist.getOptions().storage?.getItem(SESSION_STORAGE_KEY);
    expect(stored).toEqual({ state: { hasSession: true }, version: 1 });
  });
});
