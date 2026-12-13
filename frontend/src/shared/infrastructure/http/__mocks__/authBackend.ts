// Backend falso para los tests del cliente HTTP (plan-frontend §6.1 y §6.2).
//
// Imita lo que el cliente necesita del contrato de `auth` (`openapi.yaml`): `GET /auth/csrf`,
// `POST /auth/refresh` con CSRF contra la cookie, y un recurso protegido `/items` donde la
// autenticación va antes que el CSRF (§7.4). Cuenta las llamadas a cada ruta.
// Los tokens son valores fijos de test, sin significado.
import { delay, http, HttpResponse, type HttpHandler } from 'msw';

export const API = '*/api/v1';

export type RefreshBehaviour = 'ok' | 'unauthorized' | 'rateLimited' | 'serverHtml' | 'networkError';

export interface AuthBackendState {
  csrfCalls: number;
  refreshCalls: number;
  // Peticiones recibidas en `/items`, con la cabecera CSRF que traían.
  itemCalls: { method: string; csrfHeader: string | null }[];
  // El access token de las cookies es válido.
  accessValid: boolean;
  // Token que el servidor espera en `X-CSRF-Token` (el de la cookie).
  csrfCookie: string | null;
  // Respuestas sucesivas de `POST /auth/refresh`; la última se repite.
  refreshPlan: RefreshBehaviour[];
  // Retardo de `POST /auth/refresh`, para solapar peticiones.
  refreshDelayMs: number;
}

export interface AuthBackend {
  readonly state: AuthBackendState;
  readonly handlers: HttpHandler[];
}

const errorBody = (code: string, message: string) => ({
  error: { code, message, details: [], requestId: '00000000-0000-4000-8000-000000000001' },
});

export const csrfInvalid = () => HttpResponse.json(errorBody('CSRF_INVALID', 'Token CSRF no válido'), { status: 403 });
export const unauthenticated = () =>
  HttpResponse.json(errorBody('UNAUTHENTICATED', 'Sesión no válida'), { status: 401 });

export function createAuthBackend(initial: Partial<AuthBackendState> = {}): AuthBackend {
  const state: AuthBackendState = {
    csrfCalls: 0,
    refreshCalls: 0,
    itemCalls: [],
    accessValid: true,
    csrfCookie: null,
    refreshPlan: ['ok'],
    refreshDelayMs: 0,
    ...initial,
  };

  const csrfMatches = (request: Request): boolean =>
    state.csrfCookie !== null && request.headers.get('X-CSRF-Token') === state.csrfCookie;

  const item = ({ request }: { request: Request }) => {
    state.itemCalls.push({ method: request.method, csrfHeader: request.headers.get('X-CSRF-Token') });
    if (!state.accessValid) {
      return unauthenticated();
    }
    if (request.method !== 'GET' && !csrfMatches(request)) {
      return csrfInvalid();
    }
    return request.method === 'GET'
      ? HttpResponse.json({ ok: true })
      : HttpResponse.json({ created: true }, { status: 201 });
  };

  const handlers = [
    http.get(`${API}/auth/csrf`, () => {
      state.csrfCalls += 1;
      state.csrfCookie = `csrf-test-${state.csrfCalls}`;
      return HttpResponse.json({ csrfToken: state.csrfCookie });
    }),
    http.post(`${API}/auth/refresh`, async ({ request }) => {
      state.refreshCalls += 1;
      const behaviour = state.refreshPlan[Math.min(state.refreshCalls, state.refreshPlan.length) - 1] ?? 'ok';
      if (state.refreshDelayMs > 0) {
        await delay(state.refreshDelayMs);
      }
      // Orden del contrato: refresh no válido (401) antes que CSRF (403).
      if (behaviour === 'unauthorized') {
        return unauthenticated();
      }
      if (!csrfMatches(request)) {
        return csrfInvalid();
      }
      switch (behaviour) {
        case 'ok':
          state.accessValid = true;
          return new HttpResponse(null, { status: 204 });
        case 'rateLimited':
          return HttpResponse.json(errorBody('RATE_LIMITED', 'Demasiadas peticiones'), {
            status: 429,
            headers: { 'Retry-After': '42' },
          });
        case 'serverHtml':
          return new HttpResponse('<html><body>502 Bad Gateway</body></html>', {
            status: 502,
            headers: { 'Content-Type': 'text/html' },
          });
        case 'networkError':
          return HttpResponse.error();
      }
    }),
    http.get(`${API}/items`, item),
    http.post(`${API}/items`, item),
  ];

  return { state, handlers };
}

// Doble de `navigator.locks` (§6.2: jsdom no lo tiene). Bloqueo exclusivo con cola FIFO e
// `ifAvailable`, compartible entre varios clientes para simular pestañas.
export interface FakeLocks {
  request<T>(name: string, options: { ifAvailable?: boolean }, callback: (lock: unknown) => Promise<T>): Promise<T>;
  readonly granted: string[];
  readonly unavailable: string[];
}

export function createFakeLocks(): FakeLocks {
  const tails = new Map<string, Promise<void>>();
  const pending = new Map<string, number>();
  const granted: string[] = [];
  const unavailable: string[] = [];

  return {
    granted,
    unavailable,
    async request<T>(name: string, options: { ifAvailable?: boolean }, callback: (lock: unknown) => Promise<T>) {
      if (options.ifAvailable === true && (pending.get(name) ?? 0) > 0) {
        unavailable.push(name);
        return callback(null);
      }
      pending.set(name, (pending.get(name) ?? 0) + 1);
      const previous = tails.get(name) ?? Promise.resolve();
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      tails.set(
        name,
        previous.then(() => released),
      );
      await previous;
      granted.push(name);
      try {
        return await callback({ name });
      } finally {
        pending.set(name, (pending.get(name) ?? 1) - 1);
        release();
      }
    },
  };
}
