# Autenticación y sesión

Módulo `auth` del backend (`backend/src/modules/auth/`): login, sesión con refresh rotativo, CSRF, usuario actual y logout. Contrato HTTP en [`openapi.yaml`](openapi.yaml); piezas transversales (tubería, errores, límites) en [`core.md`](core.md).

> Alta, recuperación y cambio de contraseña, cierre de todas las sesiones y comandos de administración llegan en BE-F4. La baja de cuenta, en BE-F8.

## Estructura

| Capa | Contenido |
|---|---|
| `domain/` | `User`, `RefreshToken`, errores (`INVALID_CREDENTIALS`, `UNAUTHENTICATED`, `RATE_LIMITED`), escala del retardo por cuenta y puertos (`UserRepository`, `RefreshTokenRepository`, `PasswordHasher`, `TokenService`, `LoginThrottle`, `OpaqueTokenGenerator`) |
| `application/` | `LoginUser`, `RefreshSession`, `Logout`, `GetCurrentUser`, `IssueCsrfToken` y `SessionIssuer`, que emite los tokens de una sesión |
| `infrastructure/security/` | `Argon2PasswordHasher`, `JwtTokenService`, `HmacCsrfTokenService`, `CryptoOpaqueTokenGenerator` |
| `infrastructure/persistence/` | Repositorios Mongo de `users` y `refresh_tokens`, `MongoLoginThrottle` y sus fakes `InMemory*` |
| `infrastructure/http/` | Rutas (manifiesto), esquemas Zod, gestor de cookies y `SessionResolver` |
| `index.ts` | Composición: rutas, guards (autenticación, CSRF y límites), lectura de sesión y exención del límite general |

Los middlewares genéricos viven en `shared/infrastructure/http/middlewares/` y no importan el módulo: `session.ts` (lectura no bloqueante y `requireSession`) y `csrf.ts` (`createCsrfGuard`). Reciben el verificador de tokens y la resolución del vínculo por parámetro.

## Sesión

Una **sesión** es una **familia** de refresh tokens. Cada login crea una familia nueva (D-46); la anterior caduca sola.

| Token | Formato | Vida |
|---|---|---|
| Access | JWT HS256 (`jose`) con `sub`, `sid`, `iss=task-mk`, `aud=task-mk-api`, `iat`, `exp` y `jti` | `JWT_ACCESS_TTL` (15 min) |
| Refresh | Opaco, 256 bits en base64url. En `refresh_tokens` solo se guarda su SHA-256 | `REFRESH_TTL` (7 días), rotación en cada uso, nunca más allá de la familia |
| Familia | `familyId`, que es también el `sid` del access token | `REFRESH_FAMILY_TTL` (30 días) desde el login, absolutos |

El JWT se verifica con `algorithms: ['HS256']`, `issuer`, `audience`, `requiredClaims` y la hora del `Clock`. `alg: none`, otro algoritmo, otro `iss` o `aud`, otro secreto o un claim ausente dan 401 (REQ-A09). Solo el logout acepta un access token caducado, y únicamente si la firma y los claims son válidos.

### Refresh

1. Cookie de refresh ausente, desconocida, revocada o caducada → 401.
2. CSRF contra la familia del refresh → 403.
3. Cuenta bloqueada o anonimizada → 401.
4. Rotación con un `updateOne` condicional (`rotatedAt: null`, sin revocar, sin caducar). Si el token ya estaba rotado:
   - hace 30 s o menos (`REFRESH_GRACE_SECONDS`): se acepta y se emite otro sucesor (D-23). Así, dos refresh simultáneos no cierran la sesión (REQ-A03);
   - hace más: se revoca toda la familia, con los eventos `session.refresh.reused` y `session.family.revoked`, y 401 (REQ-A02).
5. Se inserta el sucesor, que hereda `familyExpiresAt`, y se comprueba que la familia no se ha revocado entretanto (D-35). Si lo está, se revoca también el sucesor y 401.

Responde 204 con access y refresh nuevos. El token CSRF no cambia. Un 401 limpia las cookies de access y refresh.

### Logout

Identifica la familia por la cookie de refresh vigente o, si falta, por el `sid` de un access token con firma válida aunque haya caducado, siempre que la familia siga viva. Con sesión exige CSRF y revoca la familia (`auth.logout`). Sin sesión responde 204 sin comprobar CSRF. Siempre limpia las tres cookies.

Un access token ya emitido sigue siendo válido hasta 15 minutos tras el logout o el bloqueo (riesgo aceptado, D-40). `GET /auth/me` sí comprueba la cuenta en cada petición.

## Cookies

Todas `HttpOnly`, `SameSite=Strict` y sin `Domain`. Con `COOKIE_SECURE=true` llevan `Secure` y prefijo; sin él (desarrollo), los nombres sin prefijo.

| Con `COOKIE_SECURE=true` | Sin él | `Path` | `Max-Age` |
|---|---|---|---|
| `__Secure-access_token` | `access_token` | `/api` | 900 s |
| `__Secure-refresh_token` | `refresh_token` | `/api/v1/auth` | 7 días, acotado al resto de vida de la familia |
| `__Host-csrf_token` | `csrf_token` | `/` | Anónimo: 7200 s. Vinculado: hasta `familyExpiresAt` |

| Evento | Cookies |
|---|---|
| `GET /auth/csrf` | Fija `csrf_token` solo si cambia |
| `login` | Fija las tres |
| `refresh` correcto | Fija access y refresh |
| `refresh` con 401 | Limpia access y refresh |
| `logout` | Limpia las tres, repitiendo `Path` y atributos |

El frontend no lee ninguna cookie: recibe el token CSRF en el body de `GET /auth/csrf` y de `login`.

## CSRF

**Formato:** `random . exp . firma`, donde:

- `random`: 32 bytes aleatorios en base64url;
- `exp`: segundos Unix;
- `firma`: `HMAC-SHA256(CSRF_SECRET, vínculo . random . exp)` en base64url.

El vínculo no viaja en el token: es el `sid` (la familia) o `anon`.

**Vínculo esperado (D-21):**

1. Si hay un access token válido, su `sid`.
2. Si no, la familia de la cookie de refresh vigente.
3. Si no, `anon`.

Así, al recargar la SPA con el access caducado, `GET /auth/csrf` devuelve un token vinculado que vale en `/auth/refresh`.

**Comprobaciones del guard**, en este orden:

1. `Sec-Fetch-Site` distinto de `same-origin` o `none`, u `Origin` distinto del origen de `APP_URL` → 403. Si faltan, se continúa (D-20).
2. Cabecera `X-CSRF-Token` presente e igual a la cookie, con `crypto.timingSafeEqual` tras comprobar la longitud.
3. Firma válida para el vínculo esperado y sin caducar.

Cualquier fallo responde 403 `CSRF_INVALID` y emite `abuse.csrf_invalid` con el motivo (`cross_site`, `origin`, `missing_header`, `missing_cookie`, `mismatch` o `invalid`). Nunca registra el token.

**Modos por ruta** (columna CSRF de plan-backend §8.1):

| Modo | Rutas | Sin sesión |
|---|---|---|
| `session` | Mutaciones con sesión | No se llega: antes da 401 la autenticación |
| `anonymous` | `login` (en F4 también `register`, `register/preview` y `password/reset`) | Espera un token `anon`. Con sesión, un token `anon` da 403 (REQ-C01) |
| `family` | `refresh` | 401 antes de comprobar CSRF |
| `conditional` | `logout` | No se comprueba |

Un test sobre el manifiesto impide declarar `anonymous` en otras rutas.

## Login

Orden: límite por IP → CSRF → validación Zod → retardo por cuenta → hash real o ficticio → resultado.

- **Respuesta neutra:** usuario inexistente, bloqueado o anonimizado y contraseña errónea dan el mismo 401 `INVALID_CREDENTIALS`. En todos los casos se ejecuta Argon2: sin hash real, contra un hash ficticio creado al arrancar (REQ-A08).
- **Retardo por cuenta** (`login_attempts`):
  - desde 5 fallos consecutivos, 1, 2, 4, 8 y 15 minutos, sin bloqueo permanente;
  - durante el retardo, 429 `RATE_LIMITED` con `Retry-After`, sin calcular el hash y exista o no la cuenta (D-28);
  - la clave es `HMAC(LOGIN_THROTTLE_SECRET, email normalizado)`, así que la colección no guarda emails;
  - el registro caduca 24 h después del último fallo, y un login correcto lo borra.
- **Límite por IP:** 10 peticiones por minuto con un contador compartido con las demás rutas estrictas (§8.5). La IP es `req.ip` según `TRUST_PROXY`; nunca se lee `X-Forwarded-For` a mano. El límite va antes que CSRF, de modo que también cuentan las peticiones sin token.
- **Eventos:** `auth.login.succeeded` o `auth.login.failed`, con la IP real. Nunca la contraseña, el token ni la cookie.

### Argon2id

Parámetros fijos en `Argon2PasswordHasher` (D-36): `m = 19 MiB`, `t = 2`, `p = 1`, el mínimo de OWASP. Como mucho 4 hashes simultáneos; el resto espera en cola.

Si cambian los parámetros, el hash de cada usuario se rehace en su siguiente login. Hay que medirlos en el VPS antes del primer despliegue.

## Límites de tasa

| Ruta | Límite |
|---|---|
| `POST /auth/login` | `auth-strict`: 10/min por IP, contador compartido (§8.5) |
| `POST /auth/refresh` con cookie vigente | 30/min por familia. No cuenta en el límite general (D-45) |
| `POST /auth/refresh` sin cookie vigente | 60/min por IP, con el límite sin sesión (contador propio de esta ruta) |
| `GET /auth/csrf`, `POST /auth/logout`, `GET /auth/me` | Solo el general |

## Eventos de seguridad

| Evento | Cuándo | `result` |
|---|---|---|
| `auth.login.succeeded` | Login correcto | `success` |
| `auth.login.failed` | Credenciales no válidas (`details.reason: invalid_credentials`) | `failure` |
| `auth.logout` | Logout con sesión | `success` |
| `session.refresh.reused` | Refresh rotado reutilizado fuera de la gracia | `failure` |
| `session.family.revoked` | Revocación de la familia por reutilización (`details.reason: refresh_reused`) | `success` |
| `abuse.csrf_invalid` | Rechazo CSRF (`details.reason`) | `failure` |
| `abuse.rate_limited` | 429 por IP (`details.limiter: auth-strict`, `refresh`…) o por cuenta (`login-account`) | `failure` |

## Rotación de secretos

- **`JWT_ACCESS_SECRET`:** invalida los access tokens. El cliente se recupera con un refresh.
- **`CSRF_SECRET`:** invalida los tokens CSRF. El cliente pide uno nuevo con `GET /auth/csrf`.
- **`LOGIN_THROTTLE_SECRET`:** reinicia los contadores del retardo por cuenta (efecto aceptado).

Rotar los dos primeros no cierra las sesiones: el refresh es opaco. Para expulsar a todos hay que vaciar además `refresh_tokens` (D-03).

## Tests

| Fichero | Qué cubre |
|---|---|
| `src/modules/auth/application/useCases.test.ts` | Casos de uso con fakes: login, retardo, rehash, rotación, gracia, reutilización, D-35, caducidad de la familia, logout, `me` y token CSRF |
| `src/modules/auth/infrastructure/security/security.test.ts` | REQ-A09, formato y caducidad del token CSRF, tokens opacos, parámetros y cola de Argon2, hash ficticio con espía |
| `src/modules/auth/infrastructure/persistence/mongo.test.ts` | Repositorios contra `mongod`: rotación atómica con 20 peticiones simultáneas, revocación idempotente, escala del retardo, HMAC y caducidad de `login_attempts` |
| `test/api/auth.test.ts` | Criterios de F3 de punta a punta: REQ-A01 a A04, A06, A08, A09, REQ-C01 a C03, cookies con y sin `COOKIE_SECURE`, CSRF por origen, límites, D-21 y logs sin secretos |
| `test/api/matrix.test.ts` | Matriz de autorización generada desde el manifiesto y arnés de REQ-Z02 |
