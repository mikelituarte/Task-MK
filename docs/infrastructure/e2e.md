# E2E contra las imágenes de producción

`make e2e` reproduce en local la cadena real Caddy → nginx → backend → MongoDB con las imágenes `prod` (SEC-012, SEC-022). Topología y ficheros: [`stack.md`](stack.md#e2e).

## Requisitos

- Docker con Compose v2 y el puerto `127.0.0.1:443` libre.
- `curl` y `jq` para `verify-edge`.
- Node 26 solo si hay tests de Playwright en `frontend/e2e/`.
- No hace falta parar el proyecto `taskmk` de desarrollo: E2E no usa sus puertos (5173, 3000 y 27017) y tiene nombre, redes y volúmenes propios.

## Qué hace `make e2e`

1. **Guarda de producción:** aborta con `TASKMK_ENV=production` o si existe `/etc/taskmk` (ver [`makefile.md`](makefile.md#guardas)).
2. **Ficheros de entorno:** si falta alguno de `infrastructure/env/e2e/` (`backend.env`, `mongodb.env`, `migrate.env` o `compose.env`), ejecuta `env-init`, que no sobrescribe nada.
3. **Limpieza previa:** `down -v` del proyecto `taskmk-e2e`, por si quedaron restos de una ejecución interrumpida.
4. **Build** de los targets `prod` de `frontend` y `backend` y de la imagen `migrate`. Con `E2E_NO_BUILD=1` (CI, S-14) se salta y usa las imágenes ya cargadas con la etiqueta `IMAGE_TAG`.
5. **`up -d --no-build --wait`** con un tiempo límite de 300 s: `mongodb` → `migrate` (termina con 0) → `backend` → `frontend` → `proxy`, todos `healthy`.
6. **Invitación por CLI** (S-12): `exec -T backend node dist/cli/index.js invite-user e2e-user@example.com` sobre la imagen `prod`. Comprueba que el enlace tiene la forma `https://localhost/register#token=…` y no lo imprime. Genera además una contraseña efímera de 48 caracteres hexadecimales en cada ejecución. Si el CLI falla, `make e2e` falla.
7. **Playwright:** si hay tests en `frontend/e2e/`, instala las dependencias si falta `node_modules` (`npm ci --ignore-scripts`), instala Chromium de forma explícita (`npx --no playwright install chromium`, sin `--with-deps`) salvo que exista `E2E_CHROMIUM_PATH` (Chromium del sistema, ver [abajo](#chromium-en-el-devcontainer)), y ejecuta `npm run test:e2e` con `E2E_BASE_URL=https://localhost`, `E2E_INVITE_URL`, `E2E_INVITE_EMAIL` y `E2E_USER_PASSWORD`. Sin tests, se omite con un aviso: no es un fallo.
8. **`verify-edge`**, después de Playwright, porque agota el límite de tasa de `/auth/login`. Se ejecuta aunque Playwright falle.
9. **Al terminar, siempre:** si algo falló, vuelca `ps -a` y las últimas 200 líneas de logs de cada servicio. Después ejecuta `down -v --remove-orphans` del proyecto `taskmk-e2e`. Conserva el código de salida: es distinto de 0 si falló cualquier paso.

Tarda unos 5 minutos con el build y menos de un minuto con `E2E_NO_BUILD=1`.

### Aislamiento del proyecto de desarrollo (S-01)

- `make e2e` fija `-p taskmk-e2e`, los ficheros (`docker-compose.yml` + `docker-compose.e2e.yml`), `--env-file infrastructure/env/e2e/compose.env` y `ENV_DIR=./env/e2e`. Ignora `COMPOSE_FILE`, `COMPOSE_PROJECT_NAME` y `COMPOSE_PROFILES` del entorno. El override declara además `name: taskmk-e2e`.
- `down -v` solo afecta a `taskmk-e2e`. Se comprobó el 2026-12-08: tras `make e2e`, los contenedores de `taskmk`, la fecha de creación del volumen `taskmk_mongo-data` y el recuento de `migrations` no cambiaron.
- Las imágenes `ghcr.io/<GHCR_OWNER>/taskmk-*:e2e` se quedan en local como caché del siguiente build. `GHCR_OWNER` sale de `env/e2e/compose.env` (`example` por defecto): nunca se publican.

## Qué comprueba `verify-edge`

`infrastructure/scripts/verify-edge` (S-13) prueba la cadena real en `https://localhost`. Verifica el certificado con la CA raíz interna de Caddy, que lee del contenedor `proxy` (`/data/caddy/pki/authorities/local/root.crt`, es pública): nunca usa `-k`. No pasa por el proxy de salida (`--noproxy '*'`) ni imprime cuerpos, cookies o logs.

| Comprobación | Requisito | Cómo |
|---|---|---|
| Cabeceras de la SPA | REQ-C05 | `index.html` y un asset `/assets/*.js` devuelven CSP, `nosniff`, `Referrer-Policy`, HSTS y `Permissions-Policy` con los valores exactos, y no devuelven `Server` |
| Sin CORS | REQ-C04 | `GET` y preflight `OPTIONS` a `/api/v1/health` con `Origin: https://evil.example`: ninguna `Access-Control-Allow-*` |
| Health público | SEC-038 | `/api/v1/health` responde 200 con exactamente `{"status":"ok"}`, sin `db` |
| Cabeceras únicas | §7.2, `plan-backend` D-31 | Ninguna cabecera repetida (salvo `Set-Cookie`) en `index.html`, el asset, `/api/v1/health` y un 404 de la API. Las cabeceras de seguridad de `/api` son las de Caddy, no las de `helmet` |
| `/health` interno | §7.1 | `https://localhost/health` devuelve `index.html` de la SPA, no el JSON del backend |
| Puerto 80 | §7.3 | `proxy` no publica el 80 y `http://localhost` no responde |
| Cookies con prefijo | `plan-backend` §8.4, SEC-031 | Crea su propio usuario (`invite-user` con un email `verify-edge-…@example.com` y `register`), para no consumir la invitación de Playwright, y hace login con CSRF anónimo. `__Secure-access_token` (`Path=/api`), `__Secure-refresh_token` (`Path=/api/v1/auth`) y `__Host-csrf_token` (`Path=/`) aparecen una vez, con `Secure`, `HttpOnly` y `SameSite=Strict`, y sin `Domain`. No hay ninguna cookie sin prefijo. Solo imprime nombres y atributos, nunca valores |
| Límite de tasa e IP real | REQ-I02 | Con `X-Forwarded-For` distinto en cada intento, `/api/v1/auth/login` llega al 429; los logs de `backend` contienen la IP real y no la falsificada (`203.0.113.x`). Un 404 es un fallo |

El orden importa: la comprobación de cookies va antes de REQ-I02, porque REQ-I02 agota el límite `auth-strict` (10 por minuto e IP, compartido por `register` y `login`). Si `register` o `login` reciben un 429 (porque Playwright o una ejecución anterior acaban de usar el límite), esperan una vez lo que indica `Retry-After`, como mucho 65 s, y reintentan.

Termina con 0 si no hay fallos; los avisos no cuentan como fallo. Se puede ejecutar a mano con el stack E2E levantado:

```sh
VERIFY_EDGE_PROJECT=taskmk-e2e infrastructure/scripts/verify-edge
```

## Red interna (C-21)

Con `app` y `data` internas, `backend` no tiene salida a Internet. Se comprobó el 2026-12-08: desde `backend` fallan tanto la conexión directa como la conexión a través del proxy que Docker inyecta en `HTTP(S)_PROXY` (`ENETUNREACH`). `frontend` sigue alcanzando a `backend`, y `proxy` a `frontend`. Si algún E2E falla por la red `app` interna, se vuelve a `app` sin `internal` y se reporta (decisión de C-21).

## Hitos

H4 (BE-F3: login, cookies y CSRF) y H6 (BE-F4: CLI `invite-user`) están cerrados desde INF-7, parte B: `verify-edge` comprueba REQ-I02 y las cookies con prefijo, y `make e2e` genera la invitación para Playwright. Se verificó el 2026-12-13 con 0 fallos y 0 avisos.

### Pendiente

| Hito | Qué falta | Qué cambia en E2E |
|---|---|---|
| H5 (FE-F4: tests en `frontend/e2e/`) | Ejecutar `smoke-csp` en `make e2e` con el Chromium de Debian del devcontainer reconstruido. Ya están el spec, la fixture de violaciones de CSP y `ignoreHTTPSErrors` solo en E2E (ver [`docs/frontend/auth.md`](../frontend/auth.md#e2e-humo-de-csp-frontende2e)) | Playwright corre dentro de `make e2e`. REQ-C06: ninguna violación de CSP en consola (V-01). Si `style-src` falla, se reporta antes de tocar la CSP; nunca `'unsafe-inline'` en `script-src`. Se comprobará si Chromium necesita librerías del sistema que no tiene el devcontainer |

#### Chromium en el devcontainer

Comprobado el 2026-12-08 y de nuevo el 2026-12-13 con `@playwright/test` 1.65.1: `npx playwright install chromium` falla en el devcontainer. `cdn.playwright.dev` responde con una redirección 307 a `storage.googleapis.com` (Chrome for Testing), que no está en `.devcontainer/egress/allowlist.txt`, y el proxy de salida la rechaza (`ERR_ACCESS_DENIED`).

Decisión del 2026-12-13 (FE-F4, vía «a»): no se amplía la lista de salida, porque `storage.googleapis.com` cubre cualquier bucket de GCS. En su lugar:

- la imagen del devcontainer instala el paquete `chromium` de Debian (firmado por Debian, se actualiza al reconstruir la imagen) y define `E2E_CHROMIUM_PATH=/usr/bin/chromium`;
- con esa variable, `make e2e` no ejecuta `playwright install`, y `frontend/playwright.config.ts` lanza ese binario con `executablePath`;
- sin la variable (CI, INF-8), se descarga el Chromium de Playwright como antes.

El Chromium de Debian sigue la versión estable y no es el build que fija Playwright (Chrome for Testing 159 en 1.65.1). Si una versión deja de ser compatible, `make e2e` falla en Playwright: se reporta antes de cambiar de vía.
