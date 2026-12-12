# Autenticación y sesión

Módulo `auth` del backend (`backend/src/modules/auth/`): login, sesión con refresh rotativo, CSRF, usuario actual, logout, alta por invitación, recuperación y cambio de contraseña, cierre de todas las sesiones y comandos de administración (`backend/src/cli/`). Contrato HTTP en [`openapi.yaml`](openapi.yaml); piezas transversales (tubería, errores, límites) en [`core.md`](core.md).

> La baja de cuenta (`DELETE /auth/me`) llega en BE-F8.

## Estructura

| Capa | Contenido |
|---|---|
| `domain/` | `User`, `RefreshToken`, `AccountToken`, `PasswordPolicy`, errores (`INVALID_CREDENTIALS`, `UNAUTHENTICATED`, `RATE_LIMITED`), escala del retardo por cuenta y puertos (`UserRepository`, `RefreshTokenRepository`, `PasswordHasher`, `TokenService`, `LoginThrottle`, `OpaqueTokenGenerator`, `AccountTokenRepository`, `CommonPasswordList`) |
| `application/` | `LoginUser`, `RefreshSession`, `Logout`, `GetCurrentUser`, `IssueCsrfToken`, `RegisterUser`, `PreviewInvite`, `ResetPassword`, `ChangePassword`, `RevokeAllSessions`, los casos de uso del CLI (`AccountAdministration.ts`) y `SessionIssuer`, que emite los tokens de una sesión |
| `infrastructure/security/` | `Argon2PasswordHasher`, `JwtTokenService`, `HmacCsrfTokenService`, `CryptoOpaqueTokenGenerator`, `FileCommonPasswordList` |
| `infrastructure/persistence/` | Repositorios Mongo de `users`, `refresh_tokens` y `account_tokens`, `MongoLoginThrottle` y sus fakes `InMemory*` |
| `infrastructure/http/` | Rutas (manifiesto), esquemas Zod, gestor de cookies y `SessionResolver` |
| `index.ts` | `createAuthModule` (rutas, guards de autenticación, CSRF y límites, lectura de sesión y exención del límite general) y `createAuthAdministration` (casos de uso del CLI, sin HTTP ni Argon2) |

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
| `login`, `register` | Fijan las tres. Crean una familia nueva (D-46) |
| `refresh` correcto | Fija access y refresh |
| `refresh` con 401 | Limpia access y refresh |
| `logout`, `sessions/revoke-all` | Limpian las tres, repitiendo `Path` y atributos |

El frontend no lee ninguna cookie: recibe el token CSRF en el body de `GET /auth/csrf`, `login` y `register`.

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
| `anonymous` | `login`, `register`, `register/preview` y `password/reset` | Espera un token `anon`. Con sesión, un token `anon` da 403 (REQ-C01) |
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

## Alta, recuperación y cuenta

No hay registro público ni envío de email: un administrador genera los enlaces con el CLI y los entrega por un canal propio.

### Tokens de cuenta

- **Tipos:** `invite` (alta, 7 días) y `password_reset` (recuperación, 1 hora).
- **Formato:** 256 bits en base64url, en el fragmento del enlace (`#token=…`). El fragmento no viaja al servidor ni queda en los logs de acceso; el frontend lo lee y lo envía en el body.
- **Almacenamiento:** en `account_tokens` solo se guarda su SHA-256 (D-38). El token en claro no está en la base de datos ni en los logs.
- **Un solo uso:** se consume con un `findOneAndUpdate` condicional (`usedAt: null`, sin caducar). De dos peticiones simultáneas, solo una gana.
- **Errores:** caducado, usado, de otro tipo o desconocido dan el mismo 422 `ACCOUNT_TOKEN_INVALID`.

### Flujos

| Ruta | Orden | Resultado |
|---|---|---|
| `POST /auth/register/preview` | Token `invite` vigente (422) | 200 `{ email }`, sin consumir el token (D-01) |
| `POST /auth/register` | Token (422) → política (400) → email ya registrado (409) → consumo (422) → alta → sesión | 201 `{ user, csrfToken }` y las tres cookies. El email sale del token: enviar `email` en el body da 400 |
| `POST /auth/password/reset` | Token `password_reset` (422) → cuenta existente y no anonimizada (422) → política (400) → consumo → nuevo hash → evento → revocar todas las familias | 204 sin sesión (D-27) |
| `POST /auth/password` | Sesión (401) → CSRF (403) → política sobre `newPassword` (400) → contraseña actual (422 `INVALID_CURRENT_PASSWORD`, D-16) → nuevo hash → revocar las demás familias | 204. La sesión actual sigue viva (REQ-A05) |
| `POST /auth/sessions/revoke-all` | Sesión → CSRF | 204. Revoca todas, incluida la actual, y limpia las tres cookies (D-30) |

Fallos a medias (§4.5, D-07):

- **Alta:** si falla la creación del usuario, el token ya está consumido y el administrador genera otro enlace. Si falla la sesión, la cuenta existe y se entra con login.
- **Recuperación:** si falla la revocación, la contraseña ya está cambiada y el evento registrado; se responde 500 y el usuario puede cerrar todas las sesiones desde la app.
- **Cambio:** si falla la revocación, se responde 500 y el usuario repite.

### Política de contraseñas

D-05. Todo fallo es 400 `VALIDATION_ERROR` sobre el campo de la contraseña (`password` en alta y recuperación, `newPassword` en el cambio), con el mismo formato que los errores de Zod.

| Regla | Dónde |
|---|---|
| 15 a 128 caracteres, sin reglas de composición | Zod, en la ruta |
| No estar en la lista de contraseñas comunes | `PasswordPolicy`, en el caso de uso |
| No coincidir con el email | `PasswordPolicy`: el email sale del token o de la cuenta, no del body |
| No coincidir con el nombre | `PasswordPolicy` |

Las tres últimas no distinguen mayúsculas.

### Lista de contraseñas comunes

`backend/data/common-passwords.txt` (D-36). La imagen `prod` la copia a `/app/data/` y el backend la carga en memoria al arrancar.

| Punto | Valor |
|---|---|
| Origen | [`danielmiessler/SecLists`](https://github.com/danielmiessler/SecLists), `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt`: las 1 000 000 contraseñas más frecuentes de la recopilación de Mark Burnett (2015) |
| Versión | commit `71e15663e90f800cfe7b48dd321387537316fb6a` (2026-12-09) |
| SHA-256 del original | `424a3e03a17df0a2bc2b3ca749d81b04e79d59cb7aeec8876a5a3f308d0caf51` |
| Licencia | MIT, Copyright (c) 2018 Daniel Miessler. El texto está en `backend/data/common-passwords.LICENSE` |
| Filtrado | Sin `\r`; de 15 a 128 caracteres (las más cortas ya las rechaza la longitud); en minúsculas; sin duplicados, en orden de bytes |
| Resultado | 10 898 entradas, 192 KB, todas ASCII imprimible |
| SHA-256 del filtrado | `cbdc28a68ea4bc20d214755fb333d816c55ceada6cc3da3bd9b70ecea42aead0`. Un test lo comprueba: cambiar el fichero exige actualizar este documento |

Para regenerarla (descarga desde `api.github.com`, en la lista de salida del devcontainer):

```sh
REF=71e15663e90f800cfe7b48dd321387537316fb6a
gh api -H 'Accept: application/vnd.github.raw' \
  "repos/danielmiessler/SecLists/contents/Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt?ref=$REF" \
  | tr -d '\r' | awk 'length($0)>=15 && length($0)<=128' | tr '[:upper:]' '[:lower:]' | LC_ALL=C sort -u \
  > backend/data/common-passwords.txt
```

## Comandos de administración

CLI en `backend/src/cli/` (§8.12). Usa la misma validación de configuración que la API y se ejecuta en el contenedor `backend` en marcha, que ya tiene `backend.env` (S-09). No escribe en disco: funciona en la imagen `prod` con `read_only`, `cap_drop: [ALL]` y `tmpfs` solo en `/tmp`.

| Entorno | Invocación |
|---|---|
| Producción y E2E | `docker compose exec -T backend node dist/cli/index.js <comando> <email>` |
| Desarrollo | `docker compose exec -T backend npx --no tsx src/cli/index.ts <comando> <email>` |

Los `make admin-*` llaman a esa invocación (ver [`makefile.md`](../infrastructure/makefile.md)). Solo los ejecuta una persona.

| Comando | Acción | stdout |
|---|---|---|
| `invite-user <email>` | Token `invite` de 7 días. Si ya existe una cuenta con ese email, error y sin enlace (D-42) | `APP_URL/register#token=…` |
| `reset-password <email>` | Token `password_reset` de 1 hora. Sin cuenta (o anonimizada), error | `APP_URL/reset-password#token=…` |
| `disable-user <email>` | Fija `disabledAt` y revoca todas las familias. Idempotente | `Cuenta desactivada y sesiones revocadas` |
| `enable-user <email>` | Quita `disabledAt`. Idempotente | `Cuenta reactivada` |

**Contrato de salida** (S-12, B6):

- stdout lleva solo el enlace o la confirmación, en una línea, sin pasar por el logger. `make e2e` captura el enlace tal cual.
- Los logs, los eventos (`account.disabled`, `account.enabled`) y los errores van a stderr (D-15). Hasta que se decida el transporte de logs, los eventos del CLI no llegan al destino externo.
- Códigos de salida: `0` si va bien; `1` si falla la operación (cuenta existente, cuenta inexistente, configuración o base de datos); `2` si el uso no es válido (comando desconocido, falta el email o no es válido).

`seed` (D-12) no existe todavía.

## Límites de tasa

| Ruta | Límite |
|---|---|
| `POST /auth/login`, `/auth/register`, `/auth/register/preview`, `/auth/password`, `/auth/password/reset` | `auth-strict`: 10/min por IP, **un solo contador** para todas (§8.5); `DELETE /auth/me` se sumará en F8 |
| `POST /auth/refresh` con cookie vigente | 30/min por familia. No cuenta en el límite general (D-45) |
| `POST /auth/refresh` sin cookie vigente | 60/min por IP, con el límite sin sesión (contador propio de esta ruta) |
| `GET /auth/csrf`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/sessions/revoke-all` | Solo el general |

## Eventos de seguridad

| Evento | Cuándo | `result` |
|---|---|---|
| `auth.login.succeeded` | Login correcto | `success` |
| `auth.login.failed` | Credenciales no válidas (`details.reason: invalid_credentials`) | `failure` |
| `auth.registered` | Alta por invitación | `success` |
| `auth.logout` | Logout con sesión | `success` |
| `auth.password.changed` | Cambio de contraseña | `success` |
| `auth.password.reset` | Recuperación de contraseña (antes de revocar las sesiones) | `success` |
| `session.refresh.reused` | Refresh rotado reutilizado fuera de la gracia | `failure` |
| `session.family.revoked` | Revocación por reutilización (`details.reason: refresh_reused`) o por `revoke-all` (`revoke_all`) | `success` |
| `account.disabled`, `account.enabled` | `disable-user`, `enable-user` (CLI: `ip` y `requestId` nulos, a stderr) | `success` |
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
| `src/modules/auth/infrastructure/persistence/mongo.test.ts` | Repositorios contra `mongod`: rotación atómica con 20 peticiones simultáneas, revocación idempotente, escala del retardo, HMAC y caducidad de `login_attempts`; consumo atómico de `account_tokens`, índice único de `users` y `revokeAllForUser` |
| `test/api/auth.test.ts` | Criterios de F3 de punta a punta: REQ-A01 a A04, A06, A08, A09, REQ-C01 a C03, cookies con y sin `COOKIE_SECURE`, CSRF por origen, límites, D-21 y logs sin secretos |
| `src/modules/auth/application/accountUseCases.test.ts` | Alta, vista previa, recuperación, cambio, revoke-all y comandos de administración con fakes, incluidos D-42 y el fallo a medias de la recuperación |
| `src/modules/auth/domain/PasswordPolicy.test.ts` | Reglas de la política sin distinguir mayúsculas |
| `src/modules/auth/infrastructure/security/FileCommonPasswordList.test.ts` | SHA-256 y filtrado de la lista común |
| `test/api/account.test.ts` | Criterios de F4: REQ-A05, REQ-A07 (14, 15, 128 y 129 caracteres, común, email y nombre en las tres rutas), token de un solo uso con peticiones simultáneas, `email` en el body, token en claro, bloqueo y desbloqueo, límite compartido |
| `test/api/matrix.test.ts` | Matriz de autorización generada desde el manifiesto y arnés de REQ-Z02 |
| `test/cli/cli.test.ts` | Contrato del CLI: stdout solo con el enlace, D-42, códigos 0, 1 y 2, configuración sin secretos y proceso real |
