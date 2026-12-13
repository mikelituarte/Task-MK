// Backend falso del módulo auth para los tests (plan-frontend §6.1 y §6.2), según openapi.yaml y,
// para `DELETE /auth/me`, el contrato supuesto de plan-frontend §7.1 (pendiente de H8).
//
// - Cuenta las llamadas a cada ruta y guarda cada petición (URL, cabeceras y cuerpo) para comprobar
//   que los tokens de los enlaces solo viajan en el cuerpo.
// - Las mutaciones exigen `X-CSRF-Token` igual a la cookie simulada; login y registro la sustituyen
//   por un token vinculado a la sesión nueva, como el backend real.
// - `override` sustituye la respuesta de una ruta para probar cada error.
// Todos los valores son fijos de test, sin significado.
import { http, HttpResponse, type HttpHandler } from 'msw';

export const API = '*/api/v1';

export const TEST_USER = { id: '0123456789abcdef01234567', email: 'ana@example.com', name: 'Ana Pérez' } as const;
export const VALID_LINK_TOKEN = 'enlace-de-prueba_valido';
export const TEST_SECRET = 'frase-de-prueba-bastante-larga';
export const TEST_NEW_SECRET = 'otra-frase-de-prueba-bastante-larga';

export type AuthRoute =
  | 'csrf'
  | 'me'
  | 'login'
  | 'refresh'
  | 'logout'
  | 'preview'
  | 'register'
  | 'changePassword'
  | 'reset'
  | 'revokeAll'
  | 'deleteMe';

export interface RecordedRequest {
  readonly route: AuthRoute;
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
}

export interface AuthServerState {
  calls: Record<AuthRoute, number>;
  requests: RecordedRequest[];
  // El access token de las cookies es válido.
  accessValid: boolean;
  // `POST /auth/refresh` responde 204 (si no, 401).
  refreshValid: boolean;
  // Token que el servidor espera en `X-CSRF-Token` (el de la cookie).
  csrfCookie: string | null;
  override: Partial<Record<AuthRoute, () => Response | Promise<Response>>>;
}

const REQUEST_ID = '00000000-0000-4000-8000-000000000002';

export function errorResponse(
  status: number,
  code: string,
  options: { details?: { field: string; message: string }[]; headers?: Record<string, string> } = {},
): Response {
  return HttpResponse.json(
    {
      error: { code, message: `Mensaje del backend (${code})`, details: options.details ?? [], requestId: REQUEST_ID },
    },
    { status, headers: options.headers },
  );
}

const noContent = () => new HttpResponse(null, { status: 204 });

export function createAuthServer(initial: Partial<Omit<AuthServerState, 'calls' | 'requests'>> = {}) {
  const state: AuthServerState = {
    calls: {
      csrf: 0,
      me: 0,
      login: 0,
      refresh: 0,
      logout: 0,
      preview: 0,
      register: 0,
      changePassword: 0,
      reset: 0,
      revokeAll: 0,
      deleteMe: 0,
    },
    requests: [],
    accessValid: false,
    refreshValid: false,
    csrfCookie: null,
    override: {},
    ...initial,
  };

  let issued = 0;
  const issueCsrf = (kind: 'anon' | 'session') => {
    issued += 1;
    state.csrfCookie = `csrf-${kind}-${issued}`;
    return state.csrfCookie;
  };

  const record = async (route: AuthRoute, request: Request) => {
    state.calls[route] += 1;
    const text = await request.clone().text();
    state.requests.push({
      route,
      method: request.method,
      url: request.url,
      headers: Object.fromEntries(request.headers.entries()),
      body: text === '' ? undefined : (JSON.parse(text) as unknown),
    });
  };

  const csrfOk = (request: Request) =>
    state.csrfCookie !== null && request.headers.get('X-CSRF-Token') === state.csrfCookie;

  const bodyOf = async (request: Request): Promise<Record<string, unknown>> =>
    (await request.clone().json()) as Record<string, unknown>;

  type Handler = (request: Request) => Response | Promise<Response>;
  // Orden del backend: autenticación (si la ruta la exige) → CSRF (mutaciones) → la ruta.
  const route =
    (name: AuthRoute, options: { auth?: boolean; csrf?: boolean }, handler: Handler) =>
    async ({ request }: { request: Request }) => {
      await record(name, request);
      const override = state.override[name];
      if (override) {
        return override();
      }
      if (options.auth === true && !state.accessValid) {
        return errorResponse(401, 'UNAUTHENTICATED');
      }
      if (options.csrf === true && !csrfOk(request)) {
        return errorResponse(403, 'CSRF_INVALID');
      }
      return handler(request);
    };

  const startSession = (status: number) => {
    state.accessValid = true;
    return HttpResponse.json({ user: TEST_USER, csrfToken: issueCsrf('session') }, { status });
  };

  const endSession = () => {
    state.accessValid = false;
    state.refreshValid = false;
    return noContent();
  };

  const handlers: HttpHandler[] = [
    http.get(
      `${API}/auth/csrf`,
      route('csrf', {}, () => HttpResponse.json({ csrfToken: issueCsrf('anon') })),
    ),
    http.get(
      `${API}/auth/me`,
      route('me', { auth: true }, () => HttpResponse.json(TEST_USER)),
    ),
    http.post(
      `${API}/auth/login`,
      route('login', { csrf: true }, async (request) => {
        const body = await bodyOf(request);
        return body['email'] === TEST_USER.email && body['password'] === TEST_SECRET
          ? startSession(200)
          : errorResponse(401, 'INVALID_CREDENTIALS');
      }),
    ),
    http.post(
      `${API}/auth/refresh`,
      route('refresh', {}, (request) => {
        if (!state.refreshValid) {
          return errorResponse(401, 'UNAUTHENTICATED');
        }
        if (!csrfOk(request)) {
          return errorResponse(403, 'CSRF_INVALID');
        }
        state.accessValid = true;
        return noContent();
      }),
    ),
    http.post(
      `${API}/auth/logout`,
      route('logout', {}, () => endSession()),
    ),
    http.post(
      `${API}/auth/register/preview`,
      route('preview', { csrf: true }, async (request) =>
        (await bodyOf(request))['token'] === VALID_LINK_TOKEN
          ? HttpResponse.json({ email: TEST_USER.email })
          : errorResponse(422, 'ACCOUNT_TOKEN_INVALID'),
      ),
    ),
    http.post(
      `${API}/auth/register`,
      route('register', { csrf: true }, async (request) =>
        (await bodyOf(request))['token'] === VALID_LINK_TOKEN
          ? startSession(201)
          : errorResponse(422, 'ACCOUNT_TOKEN_INVALID'),
      ),
    ),
    http.post(
      `${API}/auth/password`,
      route('changePassword', { auth: true, csrf: true }, async (request) =>
        (await bodyOf(request))['currentPassword'] === TEST_SECRET
          ? noContent()
          : errorResponse(422, 'INVALID_CURRENT_PASSWORD'),
      ),
    ),
    http.post(
      `${API}/auth/password/reset`,
      route('reset', { csrf: true }, async (request) =>
        (await bodyOf(request))['token'] === VALID_LINK_TOKEN
          ? noContent()
          : errorResponse(422, 'ACCOUNT_TOKEN_INVALID'),
      ),
    ),
    http.post(
      `${API}/auth/sessions/revoke-all`,
      route('revokeAll', { auth: true, csrf: true }, () => endSession()),
    ),
    // Pendiente de contrastar en H8 (BE-F8).
    http.delete(
      `${API}/auth/me`,
      route('deleteMe', { auth: true, csrf: true }, async (request) =>
        (await bodyOf(request))['currentPassword'] === TEST_SECRET
          ? endSession()
          : errorResponse(422, 'INVALID_CURRENT_PASSWORD'),
      ),
    ),
  ];

  return { state, handlers };
}

export type AuthServer = ReturnType<typeof createAuthServer>;
