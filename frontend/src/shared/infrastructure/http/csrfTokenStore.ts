// Token CSRF **solo en memoria** (plan-frontend F2, tarea 3; §7.4; SEC-010).
//
// Nunca se persiste (ni localStorage, ni sessionStorage, ni IndexedDB, ni cookie legible) y nunca
// se lee de una cookie: llega en el cuerpo de `GET /auth/csrf`, login y registro.
//
// Solo hay una obtención en curso, compartida por todos los que esperan. Cada `set` o `clear`
// invalida la obtención en curso: si `GET /auth/csrf` responde después de un login, su token
// (anónimo) no sustituye al vinculado que llegó en el login.

export interface CsrfTokenStore {
  // Token actual, o `null` si no hay.
  get(): string | null;
  // Sustituye el token (login y registro).
  set(token: string): void;
  // Olvida el token (fin de sesión).
  clear(): void;
  // Token actual o, si no hay, el de una obtención compartida.
  ensure(): Promise<string>;
  // Token nuevo tras un 403 `CSRF_INVALID`. Si el token ya cambió desde `rejected` (otra petición
  // lo renovó), devuelve el actual sin pedir otro.
  renew(rejected: string | null): Promise<string>;
}

export function createCsrfTokenStore(fetchToken: () => Promise<string>): CsrfTokenStore {
  let token: string | null = null;
  let version = 0;
  let inFlight: Promise<string> | null = null;

  const invalidate = (next: string | null): void => {
    token = next;
    version += 1;
    inFlight = null;
  };

  const ensure = (): Promise<string> => {
    if (token !== null) {
      return Promise.resolve(token);
    }
    if (inFlight === null) {
      const started = version;
      const request: Promise<string> = fetchToken().then(
        (received) => {
          if (version !== started) {
            // Llegó tarde: ya hay otro token (o se limpió). Se vuelve a pedir el vigente.
            return ensure();
          }
          inFlight = null;
          token = received;
          return received;
        },
        (error: unknown) => {
          if (inFlight === request) {
            inFlight = null;
          }
          throw error;
        },
      );
      inFlight = request;
    }
    return inFlight;
  };

  return {
    get: () => token,
    set: (next) => invalidate(next),
    clear: () => invalidate(null),
    ensure,
    renew: (rejected) => {
      if (token !== null && token !== rejected) {
        return Promise.resolve(token);
      }
      if (token !== null) {
        invalidate(null);
      }
      return ensure();
    },
  };
}
