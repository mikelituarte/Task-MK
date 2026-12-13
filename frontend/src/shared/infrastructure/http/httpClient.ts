// Cliente HTTP único (plan-frontend F2, tarea 3, y su matriz de comportamiento).
//
// - Una instancia de Axios con `baseURL` `/api/v1` y `withCredentials` (D-30). Mismo origen: sin CORS.
// - CSRF: las mutaciones esperan al token en memoria y lo envían en `X-CSRF-Token`; los GET no.
//   Un 403 `CSRF_INVALID` pide token nuevo y reintenta una sola vez (también el propio refresh).
// - Sesión: solo un 401 termina la sesión (D-22). Ante un 401 con `hasSession`, un único refresh
//   por pestaña, con cola para las peticiones concurrentes y Web Locks entre pestañas (D-24).
//   Las rutas de D-23 nunca disparan refresh.
// - Todos los errores salen como AppError.
import axios, { isAxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';
import { z } from 'zod';

import { API_BASE_URL } from '@/shared/config';

import { parseContract } from './contract';
import { createCsrfTokenStore, type CsrfTokenStore } from './csrfTokenStore';
import { CSRF_INVALID_CODE, readErrorBody, toAppError } from './errorMapper';
import { createSessionEvents, type SessionEndedHandler } from './sessionEvents';
import { persistedSessionFlag, type SessionFlag } from './sessionStore';

export const CSRF_HEADER = 'X-CSRF-Token';
// Nombre del bloqueo de Web Locks que serializa los refresh entre pestañas (D-24).
export const REFRESH_LOCK_NAME = 'taskmk:auth-refresh';

const CSRF_PATH = '/auth/csrf';
const REFRESH_PATH = '/auth/refresh';
// Un 401 en estas rutas se propaga sin intentar refresh (D-23, SEC-044).
const NO_REFRESH_PATHS: ReadonlySet<string> = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/password/reset',
  REFRESH_PATH,
  '/auth/logout',
]);
const MUTATION_METHODS: ReadonlySet<string> = new Set(['post', 'put', 'patch', 'delete']);

const csrfResponseSchema = z.object({ csrfToken: z.string().min(1) });

// Subconjunto de `navigator.locks` que usa el cliente; en tests se sustituye por un doble.
export interface RefreshLockManager {
  request<T>(name: string, options: { ifAvailable?: boolean }, callback: (lock: unknown) => Promise<T>): Promise<T>;
}

// Fase de una petición respecto a la renovación de sesión:
// - `initial`: aún no ha pasado por ningún refresh.
// - `waitedOtherTab`: otra pestaña tenía el bloqueo; se reintenta antes de refrescar aquí.
// - `refreshed`: ya hubo un refresh para ella; otro 401 se propaga.
type AuthPhase = 'initial' | 'waitedOtherTab' | 'refreshed';

interface RequestState {
  csrfRetried: boolean;
  authPhase: AuthPhase;
  // Ronda de refresh vigente cuando se envió la petición.
  refreshRound: number;
  // Token CSRF con el que se envió (para no renovarlo dos veces).
  csrfToken: string | null;
}

declare module 'axios' {
  interface AxiosRequestConfig {
    taskmkState?: RequestState;
  }
}

export interface HttpClientOptions {
  readonly baseURL?: string;
  readonly session?: SessionFlag;
  // `null` fuerza la alternativa sin Web Locks (solo cola interna).
  readonly locks?: RefreshLockManager | null;
}

export interface HttpClient {
  // Instancia para los adaptadores de `modules/*/infrastructure`.
  readonly http: AxiosInstance;
  // Operaciones de lectura y escritura del token CSRF en memoria, para los adaptadores.
  readonly csrfToken: Pick<CsrfTokenStore, 'get' | 'set'>;
  // Arranque de la app: pide `GET /auth/csrf` y guarda el token.
  start(): Promise<void>;
  // Login o registro: sustituye el token por el recibido y marca que hay sesión.
  startSession(csrfToken: string): void;
  // Fin de sesión (logout o refresh con 401): `hasSession` a falso, reacción registrada y token nuevo.
  endSession(): void;
  hasSession(): boolean;
  onSessionEnded(handler: SessionEndedHandler): () => void;
}

function defaultLocks(): RefreshLockManager | null {
  return typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null;
}

function pathOf(url: string | undefined, baseURL: string): string {
  const path = (url ?? '').split(/[?#]/u, 1)[0] ?? '';
  return path.startsWith(baseURL) ? path.slice(baseURL.length) : path;
}

export function createHttpClient(options: HttpClientOptions = {}): HttpClient {
  const baseURL = options.baseURL ?? API_BASE_URL;
  const session = options.session ?? persistedSessionFlag;
  const locks = options.locks === undefined ? defaultLocks() : options.locks;
  const events = createSessionEvents();
  const http = axios.create({ baseURL, withCredentials: true });

  const csrf = createCsrfTokenStore(async () => {
    const response = await http.get<unknown>(CSRF_PATH);
    return parseContract(csrfResponseSchema, response.data).csrfToken;
  });

  // --- Renovación de sesión ------------------------------------------------------------------

  let round = 0;
  let lastOutcome: AuthPhase = 'refreshed';
  let refreshInFlight: Promise<AuthPhase> | null = null;

  const endSession = (): void => {
    session.set(false);
    // El token en memoria sigue vinculado a la sesión muerta: se pide uno nuevo.
    csrf.clear();
    csrf.ensure().catch(() => undefined);
    events.emitSessionEnded();
  };

  const refresh = async (): Promise<void> => {
    try {
      await http.post(REFRESH_PATH);
    } catch (error) {
      const appError = toAppError(error);
      // Solo un 401 termina la sesión. 429, 5xx y red son temporales (D-22).
      if (appError.kind === 'unauthorized') {
        endSession();
      }
      throw appError;
    }
  };

  const runRefresh = async (mode: 'try' | 'force'): Promise<AuthPhase> => {
    if (locks === null) {
      // Sin Web Locks: solo la cola interna y la gracia de 30 s del backend.
      await refresh();
      return 'refreshed';
    }
    if (mode === 'force') {
      return locks.request(REFRESH_LOCK_NAME, {}, async () => {
        await refresh();
        return 'refreshed' as const;
      });
    }
    const refreshedHere = await locks.request(REFRESH_LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (lock === null) {
        return false;
      }
      await refresh();
      return true;
    });
    if (refreshedHere) {
      return 'refreshed';
    }
    // Otra pestaña está renovando: se espera a que libere el bloqueo y se reintenta la petición.
    await locks.request(REFRESH_LOCK_NAME, {}, () => Promise.resolve());
    return 'waitedOtherTab';
  };

  // Un solo refresh en curso por pestaña; las peticiones concurrentes esperan su resultado.
  const refreshOnce = (mode: 'try' | 'force'): Promise<AuthPhase> => {
    refreshInFlight ??= runRefresh(mode)
      .then((outcome) => {
        round += 1;
        lastOutcome = outcome;
        return outcome;
      })
      .finally(() => {
        refreshInFlight = null;
      });
    return refreshInFlight;
  };

  // Decide qué hacer con un 401: la fase con la que reintentar, o `null` para propagarlo.
  const recoverFrom401 = async (state: RequestState): Promise<AuthPhase | null> => {
    if (state.authPhase === 'refreshed') {
      return null;
    }
    const waited = state.authPhase === 'waitedOtherTab';
    if (round > state.refreshRound) {
      // Ya hubo un refresh después de enviarla: basta con reintentar.
      return waited ? 'refreshed' : lastOutcome;
    }
    const outcome = await refreshOnce(waited ? 'force' : 'try');
    return waited ? 'refreshed' : outcome;
  };

  // --- Interceptores -------------------------------------------------------------------------

  http.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
    const previous = config.taskmkState;
    let csrfToken: string | null = null;
    if (MUTATION_METHODS.has((config.method ?? 'get').toLowerCase())) {
      csrfToken = await csrf.ensure();
      config.headers.set(CSRF_HEADER, csrfToken);
    } else {
      config.headers.delete(CSRF_HEADER);
    }
    config.taskmkState = {
      csrfRetried: previous?.csrfRetried ?? false,
      authPhase: previous?.authPhase ?? 'initial',
      refreshRound: round,
      csrfToken,
    };
    return config;
  });

  http.interceptors.response.use(undefined, async (error: unknown) => {
    if (!isAxiosError(error) || error.config === undefined || error.response === undefined) {
      throw toAppError(error);
    }
    const { config, response } = error;
    const state = config.taskmkState;
    const path = pathOf(config.url, baseURL);

    if (state !== undefined && response.status === 403 && !state.csrfRetried) {
      if (readErrorBody(response.data)?.code === CSRF_INVALID_CODE) {
        await csrf.renew(state.csrfToken);
        return http.request({ ...config, taskmkState: { ...state, csrfRetried: true } });
      }
    }

    if (
      state !== undefined &&
      response.status === 401 &&
      path !== CSRF_PATH &&
      !NO_REFRESH_PATHS.has(path) &&
      session.get()
    ) {
      const nextPhase = await recoverFrom401(state);
      if (nextPhase !== null) {
        return http.request({ ...config, taskmkState: { ...state, authPhase: nextPhase } });
      }
    }

    throw toAppError(error);
  });

  return {
    http,
    csrfToken: { get: () => csrf.get(), set: (token) => csrf.set(token) },
    async start() {
      await csrf.ensure();
    },
    startSession(csrfToken) {
      csrf.set(csrfToken);
      session.set(true);
    },
    endSession,
    hasSession: () => session.get(),
    onSessionEnded: (handler) => events.onSessionEnded(handler),
  };
}
