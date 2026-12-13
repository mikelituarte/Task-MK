// Tema de la interfaz (plan-frontend F3, tarea 5; D-12).
//
// La preferencia (`light`, `dark` o `system`) se persiste con `persist` de Zustand. El tema efectivo
// se aplica con la clase `dark` en `<html>`, que activa las variables de shadcn de `index.css`.
// `main.tsx` llama a `initTheme()` antes de montar React: sin script inline en `index.html` (CSP
// `script-src 'self'`), a cambio de un posible parpadeo mínimo.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const THEME_STORAGE_KEY = 'taskmk:theme';
export const THEME_PREFERENCES = ['light', 'dark', 'system'] as const;
export const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = 'light' | 'dark';

interface ThemeState {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
}

function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      theme: 'system',
      setTheme: (theme) => set({ theme }),
    }),
    {
      name: THEME_STORAGE_KEY,
      version: 1,
      partialize: (state) => ({ theme: state.theme }),
      // Un valor manipulado o de otra versión no rompe el arranque: se vuelve a `system`.
      merge: (persisted, current) => {
        const theme = (persisted as { theme?: unknown } | undefined)?.theme;
        return { ...current, theme: isThemePreference(theme) ? theme : current.theme };
      },
    },
  ),
);

export function resolveTheme(theme: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (theme === 'system') {
    return prefersDark ? 'dark' : 'light';
  }
  return theme;
}

export function applyTheme(root: HTMLElement, theme: ResolvedTheme): void {
  root.classList.toggle('dark', theme === 'dark');
}

// Aplica el tema ahora y lo mantiene al día: ante cambios de la preferencia guardada y, con
// `system`, ante cambios de la preferencia del sistema operativo. Devuelve la función que deja de
// escuchar.
export function initTheme(win: Window = window): () => void {
  const root = win.document.documentElement;
  const media = typeof win.matchMedia === 'function' ? win.matchMedia(DARK_SCHEME_QUERY) : null;

  const update = (): void => {
    applyTheme(root, resolveTheme(useThemeStore.getState().theme, media?.matches ?? false));
  };

  update();
  const unsubscribe = useThemeStore.subscribe(update);
  media?.addEventListener('change', update);
  return () => {
    unsubscribe();
    media?.removeEventListener('change', update);
  };
}
