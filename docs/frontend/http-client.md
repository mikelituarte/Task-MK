# Núcleo compartido del frontend: errores, configuración y cliente HTTP

Fase FE-F2. Todo vive en `frontend/src/shared` y no importa nada de `modules` ni de `app` (plan-frontend §3.4; lo comprueba `eslint-plugin-boundaries`).

| Carpeta | Contenido |
|---|---|
| `shared/domain` | `Id`, `Paginated<T>` (`data`, `meta.page`, `meta.pageSize`, `meta.total`) y `AppError`. Sin paquetes. |
| `shared/config` | `API_BASE_URL` (`/api/v1`) y validación con Zod de `import.meta.env`. Ninguna variable `VITE_*` (D-30). |
| `shared/infrastructure/http` | Cliente Axios único, token CSRF en memoria, `hasSession`, coordinación de refresh, mapper de errores y `parseContract`. |
| `shared/infrastructure/query` | `createQueryClient()` con la política de reintentos. |
| `shared/lib` | `cn`, `formatDate` (`Intl`, `es-ES`) y `toSafeUrl` / `isSafeUrl`. |

## `AppError`

Un único error para toda la aplicación. Campos: `kind`, `status`, `code`, `message`, `details` (`{ field, message }[]`), `requestId` y `retryAfter` (segundos). No guarda la petición original (sin `cause`): la configuración de Axios lleva `X-CSRF-Token`.

| Estado HTTP | `kind` | ¿Cuerpo obligatorio? |
|---|---|---|
| Sin respuesta (red, corte, cancelación) | `network` | — |
| 400 | `validation` | Sí |
| 401 | `unauthorized` | Sí |
| 403 `CSRF_INVALID` / otro `code` | `csrf` / `forbidden` | Sí |
| 404 | `notFound` | Sí |
| 409 | `conflict` | Sí |
| 413 | `validation` | No: nginx responde HTML (D-29) |
| 422 | `business` | Sí |
| 429 | `rateLimited` | No: el de nginx no es JSON ni lleva `Retry-After` |
| 5xx | `server` | No |
| Otro estado, o cuerpo obligatorio que no cumple el formato único | `contract` | — |

El cuerpo se valida con Zod sin `.strict()` y con `code` como texto libre: un campo o código nuevo del backend no convierte un error conocido en `contract`. Si el cuerpo no trae `requestId`, se usa la cabecera `X-Request-Id`. Sin `message` del backend, se usa el texto por defecto de `sharedTexts.errors`.

Los adaptadores validan las respuestas correctas con `parseContract(schema, data)`, que lanza `AppError` `contract`.

## Cliente HTTP (`httpClient`)

Instancia única creada con `createHttpClient()`: `baseURL` `/api/v1`, `withCredentials: true`, mismo origen en todos los entornos (sin CORS).

- **Token CSRF solo en memoria.** Llega en el cuerpo de `GET /auth/csrf`, login y registro. Nunca se persiste ni se lee de una cookie: el frontend no accede a `document.cookie`. Solo hay una `GET /auth/csrf` en curso, compartida. Un `set` (login) invalida la obtención en curso, para que un token anónimo que llegue tarde no pise al vinculado.
- **`hasSession`.** Booleano persistido con `persist` de Zustand (clave `taskmk:session`), sin datos del usuario ni tokens. Solo decide si un 401 intenta refresh.
- **Fin de sesión.** `app/providers` registra la reacción con `httpClient.onSessionEnded(handler)` (limpiar la caché, resetear stores, redirigir a `/login`).

API para los adaptadores y `app`:

| Miembro | Uso |
|---|---|
| `http` | Instancia de Axios para los adaptadores de `modules/*/infrastructure`. |
| `csrfToken.get()` / `csrfToken.set(token)` | Lectura y escritura del token en memoria. |
| `start()` | Arranque: `GET /auth/csrf` (lo llama `main.tsx`). |
| `startSession(csrfToken)` | Tras login o registro: sustituye el token y marca `hasSession`. |
| `endSession()` | Logout o refresh con 401: `hasSession` a falso, reacción registrada y token nuevo. |
| `onSessionEnded(handler)` | Registro de la reacción; devuelve la función que la retira. |

### Matriz de comportamiento

| Situación | Acción |
|---|---|
| Arranque | `GET /auth/csrf` y token en memoria. Con access caducado y refresh vigente, el backend lo devuelve vinculado a la familia (D-13). |
| Mutación (`POST`, `PUT`, `PATCH`, `DELETE`) | Espera al token y envía `X-CSRF-Token`, también `/auth/refresh`. |
| `GET` | Sin la cabecera. |
| Login o registro | El adaptador llama a `startSession(csrfToken)`. El refresh no cambia el token. |
| Logout | `endSession()` y token nuevo. |
| 403 `CSRF_INVALID` | Token nuevo y un solo reintento, también en el refresh. El segundo 403 se propaga. |
| 403 con otro `code` | `forbidden`, sin reintento. |
| 401 en `/auth/login`, `/auth/register`, `/auth/password/reset`, `/auth/refresh` y `/auth/logout` (D-23) | Se propaga sin refresh. |
| 401 sin `hasSession` | `unauthorized`, sin refresh. |
| 401 con `hasSession` | Un refresh por pestaña; las peticiones concurrentes esperan y se reintentan una vez. Una petición enviada antes de un refresh ya completado solo se reintenta. |
| Refresh con 401 | `endSession()`; las peticiones en cola fallan como `unauthorized`. |
| Refresh con 429, 5xx o error de red | Temporal (D-22): la sesión sigue y la petición falla con ese error. |
| Reintento tras refresh con 401 | Se propaga sin otro refresh, salvo la espera entre pestañas. |

**Entre pestañas (D-24).** Los refresh se serializan con `navigator.locks` sobre `taskmk:auth-refresh`. Si el bloqueo está ocupado (`ifAvailable`), la pestaña espera a que quede libre y reintenta primero la petición original; solo si vuelve a dar 401 hace su único refresh bajo el bloqueo. Sin `navigator.locks`, solo la cola interna y la gracia de 30 s del backend.

Tests: `httpClient.test.ts` (un test por fila, con recuento de llamadas a `/auth/refresh` y `/auth/csrf`), con el backend falso y el doble de `navigator.locks` de `http/__mocks__/authBackend.ts`.

## `QueryClient`

`createQueryClient()`: las consultas se reintentan hasta 3 veces solo con `AppError` `network` o `server`; nunca con 4xx ni `contract`. Las mutaciones no se reintentan.

## URL de usuario

`toSafeUrl(input)` devuelve la URL normalizada o `null`. Solo acepta URL absolutas `http:` y `https:` con host, y rechaza cualquier carácter de control o espacio interior (`java\tscript:` incluido). Se pinta siempre el valor devuelto, nunca la entrada.
