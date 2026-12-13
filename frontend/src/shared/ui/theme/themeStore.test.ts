import { afterEach, describe, expect, it, vi } from 'vitest';

import { initTheme, resolveTheme, THEME_PREFERENCES, THEME_STORAGE_KEY, useThemeStore } from './themeStore';

// Doble de `matchMedia` (jsdom no lo implementa) con un cambio de preferencia controlable.
function stubColorScheme(initialDark: boolean) {
  const listeners = new Set<() => void>();
  const media = {
    matches: initialDark,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => media),
  );
  return {
    setDark(value: boolean) {
      media.matches = value;
      listeners.forEach((listener) => listener());
    },
    listenerCount: () => listeners.size,
  };
}

const isDark = () => document.documentElement.classList.contains('dark');
const storedTheme = () => useThemeStore.persist.getOptions().storage?.getItem(THEME_STORAGE_KEY);

afterEach(() => {
  vi.unstubAllGlobals();
  useThemeStore.setState({ theme: 'system' });
  useThemeStore.persist.clearStorage();
  document.documentElement.classList.remove('dark');
});

describe('themeStore', () => {
  it('empieza en system', () => {
    expect(useThemeStore.getState().theme).toBe('system');
  });

  it.each(THEME_PREFERENCES)('persiste la preferencia %s y nada más', async (theme) => {
    useThemeStore.getState().setTheme(theme);
    expect(await storedTheme()).toEqual({ state: { theme }, version: 1 });
  });

  it('recupera la preferencia guardada al rehidratar', async () => {
    await useThemeStore.persist
      .getOptions()
      .storage?.setItem(THEME_STORAGE_KEY, { state: { theme: 'dark' }, version: 1 });
    await useThemeStore.persist.rehydrate();
    expect(useThemeStore.getState().theme).toBe('dark');
  });

  it('ignora un valor guardado no válido: al arrancar queda system', async () => {
    // Valor manipulado a mano: el tipo no lo admite, por eso el cast.
    const tampered = { theme: 'neon' } as unknown as { theme: 'system' };
    await useThemeStore.persist.getOptions().storage?.setItem(THEME_STORAGE_KEY, { state: tampered, version: 1 });
    await useThemeStore.persist.rehydrate();
    expect(useThemeStore.getState().theme).toBe('system');
  });

  it('resolveTheme: system sigue la preferencia del sistema', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('initTheme', () => {
  it('aplica la clase dark en <html> según la preferencia guardada', () => {
    stubColorScheme(false);
    useThemeStore.setState({ theme: 'dark' });
    const stop = initTheme();
    expect(isDark()).toBe(true);

    useThemeStore.getState().setTheme('light');
    expect(isDark()).toBe(false);
    stop();
  });

  it('con system sigue los cambios de la preferencia del sistema operativo', () => {
    const scheme = stubColorScheme(true);
    const stop = initTheme();
    expect(isDark()).toBe(true);

    scheme.setDark(false);
    expect(isDark()).toBe(false);
    scheme.setDark(true);
    expect(isDark()).toBe(true);

    // Con una preferencia explícita, el sistema deja de mandar.
    useThemeStore.getState().setTheme('light');
    scheme.setDark(true);
    expect(isDark()).toBe(false);
    stop();
  });

  it('deja de escuchar al llamar a la función devuelta', () => {
    const scheme = stubColorScheme(false);
    const stop = initTheme();
    expect(scheme.listenerCount()).toBe(1);
    stop();
    expect(scheme.listenerCount()).toBe(0);

    useThemeStore.getState().setTheme('dark');
    expect(isDark()).toBe(false);
  });

  it('sin matchMedia, system se resuelve como claro', () => {
    vi.stubGlobal('matchMedia', undefined);
    const stop = initTheme();
    expect(isDark()).toBe(false);
    stop();
  });
});
