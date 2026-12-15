# Módulo `auth`

Fase FE-F4. Ciclo de vida de la sesión y de la cuenta: login, alta por invitación, recuperación de contraseña, logout, cambio de contraseña, cerrar todas las sesiones y baja. Se apoya en el cliente HTTP de [`http-client.md`](http-client.md) y en el armazón de [`app-shell.md`](app-shell.md). El contrato es el de `docs/backend/openapi.yaml`.

## Capas (`src/modules/auth`)

| Capa | Contenido |
|---|---|
| `domain` | Tipo `User` (`id`, `email`, `name`), puertos `AuthRepository` y `SessionState`, y los códigos de error que el módulo trata (`AUTH_ERROR_CODES`). Sin paquetes. |
| `infrastructure` | `createAxiosAuthRepository` (única capa con Axios y DTO), DTO con Zod, mapper y `createHttpSessionState` sobre el indicador `hasSession` de F2. Mocks de MSW en `__mocks__/`. |
| `application` | `AuthProvider` (Context con el repositorio y el estado de sesión), `authKeys`, `useSession`, `useHasSession` y las mutaciones. Sin Axios ni `shared/infrastructure/http`. |
| `ui` | Páginas, formularios con sus esquemas (`forms/*.schema.ts`), `useFragmentToken` y textos (`texts.ts`). Nunca llama a la API. Los campos (`FormField`) y la asignación de errores (`applyFieldErrors`, `errorMessage`) están en `shared/ui/form`, porque los comparte con `projects`. |
| `index.ts` | API pública: `AuthProvider`, `createAuthDependencies(httpClient)`, `useSession`, `useHasSession`, `useLogout` y los tipos `User`, `SessionStatus`, `SessionView` y `AuthDependencies`. No exporta páginas (D-35). |

`app/providers/AppProviders` crea las dependencias reales con `createAuthDependencies(httpClient)` y las inyecta con `AuthProvider`. Los tests las sustituyen por el mismo Context, sin mocks de módulos.

## Estado de sesión

`useSession()` lanza `GET /auth/me` con la clave `['auth','me']` y devuelve `{ status, user }`.

| Situación | `status` |
|---|---|
| Sin `hasSession` | `anonymous`, **sin pedir `/auth/me`** |
| `hasSession` y petición en curso (incluidos los reintentos de red y 5xx) | `loading` |
| `/auth/me` correcto, o usuario guardado por login o registro | `authenticated`, con `user` |
| 401 definitivo: el cliente ya intentó un refresh, o el refresh dio 401 | `anonymous`. Si `hasSession` seguía activo, `session.end()` lo pone a falso y lanza la reacción de fin de sesión |
| 429, 5xx o red tras los reintentos | `authenticated` sin `user`. Son temporales (D-22): la sesión sigue y cada pantalla muestra su error |

**`/auth/me` solo se pide con `hasSession`.** Sin el indicador, la respuesta sería siempre 401: no aporta nada, gasta el límite sin sesión (60/min por IP) y ensucia los logs. Además, el cliente no intenta refresh sin `hasSession`, así que una visita anónima no llama ni a `/auth/me` ni a `/auth/refresh` (matriz de F2, SEC-044). Si alguien conserva cookies válidas pero ha perdido el indicador (por ejemplo, porque borró los datos del sitio), verá el login y tendrá que entrar de nuevo.

`hasSession` lo fijan login y registro: el adaptador entrega el `csrfToken` de la respuesta a `httpClient.startSession`, que sustituye el token anónimo por el vinculado (REQ-C02). Un `/auth/me` correcto no vuelve a fijarlo: solo se pide con el indicador activo, y fijarlo podría deshacer un logout que hubiera ocurrido mientras la petición estaba en curso. Login y registro guardan además el usuario en `['auth','me']`. El staleTime es de 5 minutos.

## Mutaciones

| Hook | Petición | Después |
|---|---|---|
| `useLogin` | `POST /auth/login` | Sesión iniciada y usuario en caché. Un 401 no dispara refresh (D-23) |
| `useRegisterPreview(token)` | `POST /auth/register/preview` | Email de la invitación, sin consumirla (D-01). Consulta con clave fija (`['auth','invitePreview']`) y `gcTime: 0`: el token no entra en ninguna clave |
| `useRegister` | `POST /auth/register` | Como el login |
| `useLogout` | `POST /auth/logout` | `session.end()` **siempre**, aunque la petición falle (SEC-001) |
| `useChangePassword` | `POST /auth/password` | La sesión actual continúa (REQ-A05) |
| `useResetPassword` | `POST /auth/password/reset` | No crea sesión (D-21): la página lleva a `/login` |
| `useRevokeAllSessions` | `POST /auth/sessions/revoke-all` | `session.end()` (D-20) |
| `useDeleteAccount` | `DELETE /auth/me` con `{ currentPassword }` | `session.end()`. **Pendiente de contrastar en H8** |

`session.end()` es `httpClient.endSession()`: pone `hasSession` a falso, pide un token CSRF anónimo nuevo y lanza la reacción registrada por `app` (vacía la caché, resetea los stores salvo el tema y navega a `/login`).

### Baja de cuenta: contrato supuesto

`DELETE /auth/me` no está en `openapi.yaml`: llega con BE-F8. FE-F4 usa el contrato de `plan-frontend` §7.1, confirmado el 2026-12-13, y lo prueba solo con MSW:

- cuerpo `{ currentPassword }`;
- 204, que limpia las cookies;
- 422 `INVALID_CURRENT_PASSWORD`, mostrado en el campo, y 422 `LAST_OWNER`, con un aviso que pide transferir la propiedad del proyecto;
- 401 y 403, como cualquier ruta con sesión.

Se contrasta con el backend real en H8. Contra el backend actual, la ruta da 404.

## Pantallas

| Ruta | Contenido |
|---|---|
| `/login` | Email y contraseña. No enlaza a `/register` (SEC-003). |
| `/register#token=…` | Email de la invitación en solo lectura, nombre y contraseña nueva. |
| `/reset-password#token=…` | Contraseña nueva. Tras el éxito, aviso y `/login`. |
| `/account` | Datos del usuario, cambio de contraseña, cerrar todas las sesiones (con confirmación) y baja (contraseña actual y confirmación en un diálogo). |

### Errores en los formularios

- **Validación en el cliente** (`forms/fields.ts`). Contraseña nueva: de 15 a 128 caracteres, sin reglas de composición. Nombre: de 2 a 80 caracteres, recortando los espacios de los extremos. Contraseña existente (login y contraseña actual): presente y como mucho 128 caracteres. Email del login: formato válido y como mucho 254 caracteres.
- **Los `details` de un 400** se asignan a su campo con `setError` (`applyFieldErrors`). Así llegan los rechazos que solo decide el backend: contraseña común o igual al email o al nombre.
- **`INVALID_CURRENT_PASSWORD`** se muestra en el campo de la contraseña actual (D-15).
- **Login.** Un 400 o un 401 muestran siempre el mismo mensaje genérico: nunca el del backend ni pistas sobre la causa.
- **429.** Muestra la espera que indica `Retry-After`, en segundos o en minutos (D-40). Si la respuesta no trae `Retry-After`, como el 429 de nginx, el mensaje es genérico.
- **Resto de errores** (red, 5xx, `LAST_OWNER`): un toast con el mensaje.
- **Enlace no válido** (`ACCOUNT_TOKEN_INVALID` en la vista previa, en el alta o en la recuperación, o un 400 del token): pantalla que pide abrir de nuevo el enlace original o pedir otro al administrador (D-38).
- **Alta con `EMAIL_ALREADY_REGISTERED`** (409): aviso con un botón para iniciar sesión.

## Enlaces con token (`useFragmentToken`)

1. El token se lee **una vez**, en el estado inicial del componente. Solo se aceptan tokens base64url de hasta 256 caracteres. Solo vive en la memoria del componente: nunca se persiste, se registra ni entra en una query key, un mensaje o un log.
2. Tras montar, se quita de la URL con una navegación `replace` del router, que en el navegador es `history.replaceState`: el router y la barra de direcciones quedan coherentes y no se añade ninguna entrada al historial. Con el doble montaje de `StrictMode` el estado se conserva y la segunda limpieza no cambia nada.
3. **Con sesión**, `PublicOnlyRoute` redirige con `replace` antes de montar la página, y el fragmento desaparece con esa redirección.
4. **Con un `hasSession` antiguo** que acaba en 401, la reacción de fin de sesión no saca al usuario de `/register` ni de `/reset-password` (ver [`app-shell.md`](app-shell.md#providers-srcappproviders)): la página se monta y lee el token.
5. **Sin token, o tras recargar** (el fragmento ya no está), se muestra el enlace no válido (D-38). El enlace sigue sin usar y se puede volver a abrir desde su origen.
6. El token viaja solo en el cuerpo de `register/preview`, `register` y `password/reset`, nunca en la URL ni en las cabeceras.

## Tests

- **Adaptador** (`AxiosAuthRepository.test.ts`): cada operación con MSW, sus errores y respuestas que incumplen el contrato (`contract`).
- **Hooks** (`application/*.test.tsx`): el cliente HTTP real sin Web Locks, el adaptador real y el backend falso (`__mocks__/authServer.ts`), con recuento de llamadas por ruta. Incluyen que una visita anónima no llama a `/auth/me` ni a `/auth/refresh` y que un 401 en login no dispara refresh.
- **Formularios y páginas** (`ui/**/*.test.tsx`): cada camino feliz y cada error. Incluyen los límites 14, 15, 128 y 129, la URL sin token tras montar, el email en solo lectura, el token solo en el cuerpo, la recarga y que ninguna pantalla enlaza a `/register`.
- **Flujo con los providers reales** (`app/router/sessionFlow.test.tsx`): un logout con la petición fallida deja la caché y los stores limpios, conserva el tema y lleva a `/login`.

El backend falso imita el CSRF del real: las mutaciones exigen `X-CSRF-Token` igual a la cookie simulada, y login y registro la sustituyen por un token vinculado.

## E2E: humo de CSP (`frontend/e2e/`)

| Fichero | Función |
|---|---|
| `e2e/fixtures/test.ts` | Fixture automática para todos los specs. Recoge las violaciones de CSP de la consola de Chromium y de los eventos `securitypolicyviolation`, que un script de arranque inyectado por Playwright (CDP, no inline) reenvía a la consola. Si hay alguna, el test falla (REQ-C06). Los specs importan `test` y `expect` de aquí. |
| `e2e/smoke-csp.spec.ts` | Carga `/login`, cambia el tema dos veces con el selector (menú de Radix con bloqueo de scroll) y provoca un toast de sonner con un login fallido. Usa un email sin cuenta y una credencial fija de test: **no consume la invitación** de `E2E_INVITE_URL`, que es para `critical-flow` (F8). Si una ejecución anterior agotó el límite por IP, acepta el toast de espera. |

- **Certificado de Caddy.** El stack E2E usa la CA interna de Caddy (`tls internal`). Playwright usa `ignoreHTTPSErrors: true`, solo en su configuración de E2E. La cadena de certificados la valida `verify-edge` con la CA raíz real.
- **Navegador.** `playwright.config.ts` lanza el Chromium que indique `E2E_CHROMIUM_PATH`, a través de `executablePath`. Si la variable no está definida, usa el que instala `npx playwright install chromium`, que es el caso de la CI. En el devcontainer, la descarga de Playwright redirige a `storage.googleapis.com`, que está fuera de la lista de salida. Por eso se aprobó el 2026-12-13 usar el paquete `chromium` de Debian, preinstalado en la imagen del devcontainer (vía «a»).
- Los specs restantes de la tabla de `plan-frontend` §6.3 (`critical-flow`, `cookies-and-storage`, `session-refresh` y `xss-inert`) llegan en F8.
