# Núcleo transversal del backend

Piezas comunes a todos los módulos: configuración, logs, eventos de seguridad, base de datos, tubería HTTP, errores, health checks y ciclo de vida del proceso. Código en `backend/src/shared/`, `backend/src/app.ts`, `backend/src/composition.ts` (composición de los módulos, compartida con los tests) y `backend/src/main.ts`. Contrato HTTP en [`openapi.yaml`](openapi.yaml).

## Configuración

`shared/infrastructure/config/config.ts` valida el entorno con Zod al arrancar. Lee exactamente:

- las variables de `infrastructure/env/backend.env.example`: `PORT`, `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_ACCESS_TTL`, `REFRESH_TTL`, `REFRESH_FAMILY_TTL`, `REFRESH_GRACE_SECONDS`, `CSRF_SECRET`, `LOGIN_THROTTLE_SECRET`, `APP_URL` y `LOG_LEVEL`;
- `NODE_ENV`, `COOKIE_SECURE` y `TRUST_PROXY`, que fija `environment:` de cada override de Compose (S-03, ver [`environment.md`](../infrastructure/environment.md)).

Todas son obligatorias y no hay valores por defecto: una variable vacía cuenta como ausente.

| Variable | Validación |
|---|---|
| `NODE_ENV` | `development`, `test` o `production` |
| `PORT` | Entero de 1 a 65535 |
| `MONGODB_URI` | URI `mongodb://` con el nombre de la base de datos en el path; sin `CHANGE_ME` |
| `JWT_ACCESS_SECRET`, `CSRF_SECRET`, `LOGIN_THROTTLE_SECRET` | Al menos 32 bytes y sin `CHANGE_ME` |
| `JWT_ACCESS_TTL`, `REFRESH_TTL`, `REFRESH_FAMILY_TTL` | Duración: entero positivo con `s`, `m`, `h` o `d` (`15m`, `7d`) |
| `REFRESH_GRACE_SECONDS` | Entero ≥ 0 |
| `COOKIE_SECURE` | `true` o `false`; `true` obligatorio con `NODE_ENV=production` |
| `APP_URL` | URL `http` o `https` con solo protocolo, host y puerto |
| `LOG_LEVEL` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` o `silent` |
| `TRUST_PROXY` | Entero ≥ 0 (`1` en desarrollo, `2` en producción y E2E) |

El arranque también falla si existe cualquier variable `BACKUP_*` o `MONGO_INITDB_*` (REQ-I03). El backend no lee `CORS_ORIGIN` ni `JWT_REFRESH_SECRET`.

Si algo falla, el proceso escribe en stderr todos los problemas a la vez y sale con código 1. Cada problema tiene la forma `VARIABLE: motivo` y nunca incluye el valor recibido.

Para añadir una variable hay que actualizar a la vez `backend.env.example`, el esquema de `config.ts`, su test y esta tabla.

## Logs

Se usan `pino` y `pino-http` (`shared/infrastructure/logger/`). El formato depende del entorno:

- JSON, una línea por evento en stdout, en producción y en tests;
- legible con `pino-pretty` solo con `NODE_ENV=development`.

Cada petición genera una línea con `requestId`, `ip` (la de `req.ip`, según `TRUST_PROXY`), método, URL, estado y duración. El nivel es `warn` para un 4xx y `error` para un 5xx.

Redacción, con el valor `[REDACTED]` (SEC-040, REQ-I08):

- `req.headers.cookie`, `req.headers["x-csrf-token"]` y `req.headers.authorization`;
- `res.headers["set-cookie"]`;
- los campos `password`, `passwordHash`, `currentPassword` y `newPassword`, hasta cuatro niveles de profundidad.

Un error no controlado se registra con su pila y el `requestId`. La respuesta no incluye nada de eso.

## Eventos de seguridad

El puerto es `SecurityEventLogger` (`shared/application/`) y el adaptador `PinoSecurityEventLogger` lo implementa con el logger. Cada evento genera una línea JSON con estos campos:

| Campo | Contenido |
|---|---|
| `securityEvent` | `true`, para filtrar estos eventos |
| `event` | Nombre del catálogo (`SECURITY_EVENTS`, plan-backend §8.9) |
| `userId` | Usuario o `null` |
| `ip` | IP del cliente o `null` |
| `requestId` | ID de la petición o `null` (CLI) |
| `result` | `success` (nivel `info`) o `failure` (nivel `warn`) |
| `details` | Opcional. Solo valores simples, nunca secretos ni texto libre del usuario |

Infraestructura construye sus alertas sobre `event`: renombrar un evento es un cambio de contrato.

## Base de datos

`connectDatabase(uri)` (`shared/infrastructure/database/`):

- conecta con el driver nativo;
- toma la base de datos del path del URI;
- hace un `ping` antes de dar el arranque por bueno.

El `ping` de los health checks tiene un plazo de 2 s, por debajo de los 5 s del `HEALTHCHECK`, y nunca lanza. El driver reconecta solo cuando MongoDB vuelve.

El backend nunca crea ni borra colecciones o índices: lo hacen las migraciones (SEC-024). Una regla de ESLint prohíbe en `src/` las llamadas `createIndex`, `createIndexes`, `createCollection`, `dropIndex`, `dropIndexes`, `dropCollection` y `dropDatabase`.

## Tubería HTTP

Orden global (`app.ts`, plan-backend §3.7):

1. `x-powered-by` desactivado, `trust proxy` con el entero de `TRUST_PROXY` (nunca `true`) y analizador de query `simple`.
2. `requestId`: genera un UUID, ignora el de la petición y lo devuelve en `X-Request-Id`.
3. `pino-http`.
4. `helmet`: CSP `default-src 'none'`, sin HSTS (lo pone Caddy, D-31).
5. `Cache-Control: no-store`.
6. `cookie-parser`.
7. Health checks, antes de cualquier límite de tasa (D-45).
8. Lectura no bloqueante de la sesión: con un access token válido fija `req.session` y `req.actor`; sin él, sigue sin sesión (la aporta `auth`, ver [`authentication.md`](authentication.md)).
9. Límite general:
   - 60 peticiones/min por IP sin sesión;
   - con sesión, 300 peticiones/min por usuario, de ellas 60 mutaciones;
   - `POST /auth/refresh` con cookie de refresh no cuenta: tiene su propio límite (D-45).
10. Routers de los módulos.
11. `notFound` (404 `NOT_FOUND`).
12. `errorHandler`.

No se monta `cors` en ningún entorno, y ninguna respuesta lleva `Access-Control-Allow-*` (REQ-C04).

### Manifiesto de rutas (D-43)

Cada módulo declara sus rutas en un `RouteModule` (`shared/infrastructure/http/routes/manifest.ts`), y el router se construye a partir de él. Cada ruta declara:

- método y ruta completa;
- autenticación;
- CSRF;
- límite de tasa;
- fila de la matriz de autorización: `anonymous` y `user` desde F3; `outsider`, `member` y `owner` desde F5; `invitee` (el invitado de una invitación vigente) y `coOwner` (`owner` de un proyecto con otro `owner`) desde F6; `author` (el `member` que creó la tarea, en las rutas `/tasks/:taskId`) desde F7;
- si lleva body JSON;
- esquemas Zod de params, query y body.

Cadena por ruta:

- con sesión: autenticación (401) → CSRF (403) → límite específico → `express.json` (100 KB, solo `application/json`) → validación → controller;
- sin sesión (login, refresh…): límite específico → CSRF → `express.json` → validación → controller. El límite va primero para que cuenten también las peticiones sin token CSRF válido.

Un límite puede ser una cadena de middlewares: el de refresh resuelve la familia de la cookie antes de contar. El límite `invitations` (20/h por usuario, `POST /projects/:projectId/invitations`) lo crea `src/composition.ts` con clave por usuario. Las rutas de `tasks` solo usan el límite general.

El constructor falla al arrancar en tres casos, de modo que nunca se monta una ruta desprotegida:

- una ruta pide un guard de autenticación, de CSRF o un límite específico que no se ha proporcionado;
- hay una ruta duplicada.

Solo los health checks pueden declarar `rateLimit: 'none'`.

### Validación

`validate` guarda el resultado en `req.validated`, porque Express 5 no deja reasignar `req.query`. Un fallo responde 400 `VALIDATION_ERROR` con `details: [{ field, message }]`:

- **`field`:** los campos del body van sin prefijo (`title`); los de query y params, con `query.` o `params.`. Un error del objeto entero usa `body`, `query` o `params`.
- **`message`:** mensaje propio en español. Nunca se usan los mensajes de Zod, que pueden repetir valores o claves enviadas. Una clave desconocida da `Contiene campos no permitidos` sobre el objeto, sin nombrar la clave.

Esquemas comunes en `shared/infrastructure/http/schemas.ts`: query vacía, ID de ruta (`^[0-9a-f]{24}$`) y paginación (`page` de 1 a 1000, por defecto 1; `pageSize` de 1 a 100, por defecto 20). Un parámetro repetido llega como array y da 400. `objectId.ts` (`shared/infrastructure/database/`) convierte un ID a `ObjectId` sin lanzar con entrada externa y detecta el error de clave duplicada.

### Errores

Formato único (plan-backend §8.3): `{ "error": { "code", "message", "details", "requestId" } }`.

| Origen | Respuesta |
|---|---|
| `HttpError(code, message, details)` | Estado de la tabla de §8.3 |
| `DomainError` con código de §8.3 | Su estado y su mensaje |
| `DomainError` con código desconocido | 500 |
| JSON mal formado | 400 `VALIDATION_ERROR` |
| Body de más de 100 KB | 413 `PAYLOAD_TOO_LARGE` |
| Límite de tasa | 429 `RATE_LIMITED` con `Retry-After` y evento `abuse.rate_limited` |
| `DomainError` con `retryAfterSeconds` (retardo por cuenta del login) | 429 `RATE_LIMITED` con `Retry-After` |
| Cualquier otro error | 500 `INTERNAL_ERROR`, sin mensaje ni pila |

## Health checks

| Ruta | 200 | 503 |
|---|---|---|
| `GET /health` (interno: Docker y Compose) | `{ "status": "ok", "db": "up" }` | `{ "status": "error", "db": "down" }` |
| `GET /api/v1/health` (público) | `{ "status": "ok" }` | `{ "status": "error" }` |

Ninguna de las dos cuenta para el límite de tasa.

## Ciclo de vida (`main.ts`)

1. Valida la configuración. Si falla, escribe en stderr y sale con código 1.
2. Conecta con MongoDB. Si falla, registra el error, sin la contraseña del URI, y sale con código 1.
3. Crea la app y escucha en `PORT`, con `requestTimeout` de 30 s, acorde con `proxy_read_timeout` de nginx.
4. **Parada:**
   - `SIGTERM` o `SIGINT`: deja de aceptar conexiones, espera a las peticiones en curso, cierra MongoDB y sale con código 0.
   - Si tarda más de 8 s, sale con código 1.
   - `unhandledRejection` y `uncaughtException` se registran como `fatal` y siguen la misma parada con código 1.

Comprobado el 2026-12-06 con la imagen `prod`, `mongo:8.0.38` y las restricciones de Compose (`read_only`, `tmpfs` en `/tmp`, `cap_drop: [ALL]`, `no-new-privileges`):

- queda `healthy` en unos 8 s y `/health` responde 200;
- al parar `mongo`, las dos rutas responden 503;
- `docker stop` termina con código 0;
- los secretos no aparecen en los logs.

## Tests

| Fichero | Qué cubre |
|---|---|
| `src/shared/infrastructure/config/config.test.ts` | Cada rechazo de configuración y que los mensajes no incluyen valores |
| `src/shared/infrastructure/http/routes/manifest.test.ts` | El constructor falla si falta un guard o hay rutas duplicadas |
| `src/shared/infrastructure/logger/PinoSecurityEventLogger.test.ts` | Campos de los eventos de seguridad |
| `test/api/app.test.ts` | Cabeceras, CORS, 404, 500, JSON mal formado, 413, validación, `X-Request-Id`, límites de tasa y redacción de logs |
| `test/api/health.test.ts` | 200 y 503 contra un `mongod` real |
| `test/api/main.test.ts` | Arranque y `SIGTERM` con código 0; errores de configuración y de conexión sin secretos |

Los tests de `auth`, incluida la matriz de autorización, están en [`authentication.md`](authentication.md#tests). Los de `projects`, en [`projects.md`](projects.md#tests). Los de `tasks`, en [`tasks.md`](tasks.md#tests).

`test/support/app.ts` crea la app con límites altos, logger en memoria, reloj fijo y secretos de test.
