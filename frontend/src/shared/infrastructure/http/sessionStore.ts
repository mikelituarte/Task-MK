// Indicador `hasSession` (plan-frontend F2, tarea 3; §3.5; D-06, SEC-044).
//
// Es solo un booleano no sensible: dice si hay que intentar un refresh ante un 401. No guarda
// datos del usuario ni tokens. Se persiste con `persist` de Zustand (almacenamiento por defecto)
// para que una recarga sepa que hubo sesión y pueda renovarla con la cookie de refresh.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const SESSION_STORAGE_KEY = 'taskmk:session';

interface SessionState {
  hasSession: boolean;
  setHasSession: (value: boolean) => void;
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      hasSession: false,
      setHasSession: (value) => set({ hasSession: value }),
    }),
    {
      name: SESSION_STORAGE_KEY,
      version: 1,
      partialize: (state) => ({ hasSession: state.hasSession }),
    },
  ),
);

// Acceso al indicador desde el cliente HTTP, sustituible en tests.
export interface SessionFlag {
  get(): boolean;
  set(value: boolean): void;
}

export const persistedSessionFlag: SessionFlag = {
  get: () => useSessionStore.getState().hasSession,
  set: (value) => useSessionStore.getState().setHasSession(value),
};
