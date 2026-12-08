# Stack de Docker Compose

Ficheros en `infrastructure/`:

| Fichero | Uso |
|---|---|
| `docker-compose.yml` | Base: servicios, redes, volumen, health checks y restricciones. Sin `ports:`. No se usa solo |
| `docker-compose.dev.yml` | Desarrollo: build local (`target: dev`), código montado, `migrate` automático y puertos en `127.0.0.1` |
| `docker-compose.prod.yml` | Producción: imágenes de GHCR por SHA, `proxy` (Caddy) como único servicio con puertos, redes `app` y `data` internas, límites y rotación de logs. Ver [Producción](#producción) |
| `docker-compose.e2e.yml` | E2E: imágenes `prod` construidas en local, `proxy` en `https://localhost` con la CA interna de Caddy. Lo usa `make e2e` (ver [`e2e.md`](e2e.md)) |
| `caddy/Caddyfile` | Configuración de Caddy, la misma para `prod` y `e2e` (S-31). Ver [Caddy](#caddy) |

## Registro de imágenes base

Todas se fijan por digest y las actualiza Dependabot con 7 días de espera. Al cambiar una, se actualiza esta tabla.

| Imagen | Versión | Digest | Consultado | Dónde |
|---|---|---|---|---|
| `mongo` | 8.0.38 | `sha256:479e85ced54ffb8a40dade1dcde2da2a9ae858515b9415e9cc54bfb8f0575d01` | 2026-11-23 | `docker-compose.yml` (`mongodb`) |
| `node` | 26-alpine (Node 26.13.1) | `sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5` | 2026-11-23 | `infrastructure/mongodb/Dockerfile` (`migrate`), `backend/Dockerfile` y `frontend/Dockerfile` (`deps`, `dev`, `build`) |
| `nginxinc/nginx-unprivileged` | 1.30.6-alpine (nginx 1.30.6, Alpine 3.24.2) | `sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03` | 2026-12-06 (imagen del 2026-10-19) | `frontend/Dockerfile` (`prod`) |
| `caddy` | 2.11.9-alpine (Caddy v2.11.9, Alpine 3.24.4) | `sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0` | 2026-12-08 (imagen del 2026-11-05) | `docker-compose.prod.yml` y `docker-compose.e2e.yml` (`proxy`) |

### Actualizaciones de `mongo`

- Dependabot solo propone parches de 8.0.x y reconstrucciones de la misma versión: `.github/dependabot.yml` ignora los cambios de versión mayor y menor de `mongo`.
- Pasar a otra versión mayor o menor (8.2, 9.0…) cambia la *featureCompatibilityVersion* (FCV) de los datos. Es una decisión humana aparte, con backup previo, subida de FCV por pasos y la misma versión en `mongodb-memory-server` del backend.
- Dependabot no actualiza esta tabla. Al fusionar un PR de Dependabot que cambie `mongo`, hay que actualizar aquí la versión y el digest y, si cambia la versión, avisar al backend para que alinee `mongodb-memory-server`.

La versión de MongoDB es la misma que deben usar los tests del backend con `mongodb-memory-server`.

## Desarrollo

### Servicios

| Servicio | Imagen | Redes | Puerto publicado | Health check | Espera a |
|---|---|---|---|---|---|
| `mongodb` | `mongo` (registro) | `data` | `127.0.0.1:27017` | `mongosh` `ping` contra la IP del contenedor | — |
| `migrate` | `infrastructure/mongodb/Dockerfile` | `data` | — | — (tarea puntual, termina con 0) | `mongodb` `healthy` |
| `backend` | `backend/Dockerfile`, `target: dev` | `app`, `data` | `127.0.0.1:3000` | `GET /health` en 3000 | `mongodb` `healthy` y `migrate` terminado con 0 |
| `frontend` | `frontend/Dockerfile`, `target: dev` | `edge`, `app` | `127.0.0.1:5173` | `GET /` en 5173 | `backend` `healthy` |

- `frontend` no está en `data`: no ve `mongodb` (SEC-035).
- En `dev` ninguna red es `internal`. En `prod` y `e2e`, `data` y `app` lo son (fase 7).
- Volumen nombrado `mongo-data` para `/data/db`. `init.js` se monta en solo lectura.
- `backend` y `frontend` montan su código en `/app`, con un volumen anónimo en `/app/node_modules`.
- `migrate` monta `infrastructure/mongodb/migrations/` en lectura y escritura, porque `migrate-mongo create` escribe ahí; `up` no escribe nada. Para crear una migración, se ejecuta con el uid del usuario, para que el fichero sea suyo:

  ```sh
  make migrate-create n=<descripcion>
  ```

  Equivale a `docker compose … run --rm --no-deps --user "$(id -u):$(id -g)" migrate create <descripcion>` (ver [`makefile.md`](makefile.md)).
- `NODE_ENV`, `COOKIE_SECURE` y `TRUST_PROXY` los fija `environment:` del override (S-03, ver [`environment.md`](environment.md)).

### Restricciones de contenedor

| Servicio | `no-new-privileges` | `cap_drop: [ALL]` | `read_only` | `tmpfs` | `pids_limit` |
|---|---|---|---|---|---|
| `frontend` | Sí | Sí | Sí | `/tmp`, `/var/cache/nginx` | 200 |
| `backend` | Sí | Sí | Sí | `/tmp` | 200 |
| `migrate` | Sí | Sí | Sí | `/tmp` | 200 |
| `mongodb` | Sí | No | No | — | 500 |

Los límites de CPU y memoria (`deploy.resources`) son solo de producción.

En `dev`, `read_only` no necesita excepciones ni `tmpfs` extra (comprobado el 2026-12-06):

- `backend` (`tsx watch`) escribe su caché de compilación en `/tmp/tsx-1000/`, que es `tmpfs`.
- `frontend` (Vite) escribe en `node_modules/.vite` y `node_modules/.vite-temp`, dentro del volumen anónimo, y la caché de compilación de Node en `/tmp`.
- npm y npx escriben su caché en `/tmp` (`npm_config_cache=/tmp/.npm`, fijado en los Dockerfiles).
- El código montado se puede escribir: es un bind mount, no la capa de la imagen.

Si un cambio futuro hace que un servicio intente escribir en otro sitio, el log mostrará `EROFS` o `read-only file system`. La solución es añadir un `tmpfs`, no quitar `read_only`. Quitarlo exige una excepción documentada aquí.

### Health check de `mongodb`

La imagen oficial de `mongo` arranca, al inicializar un volumen vacío, un `mongod` temporal que solo escucha en `127.0.0.1`, ejecuta `init.js` y lo para antes de arrancar el definitivo. Un `ping` a `localhost` responde también al temporal, y `mongodb` quedaría `healthy` antes de que existan los usuarios. Por eso el health check conecta a `$(hostname)`, la IP del contenedor, a la que solo responde el servidor definitivo.

Se aparta del comando del plan (`mongosh --quiet --eval "db.adminCommand('ping').ok"`, sin `--host`). Se comprobó el 2026-11-23: durante `init.js`, el comando del plan ya daba OK y el nuevo no.

### Arrancar

Desde la raíz del repositorio. Todos los comandos están en [`makefile.md`](makefile.md).

```sh
make env-init           # una sola vez: genera infrastructure/env/*.env e infrastructure/.env
make up                 # build, migraciones y espera a healthy
make ps
```

`make up` ejecuta `docker compose -f docker-compose.yml -f docker-compose.dev.yml --project-directory infrastructure up -d --build --wait`. `ENV_DIR` sale de `infrastructure/.env`; si falta ese fichero, `make` aborta y pide `make env-init`.

Con un volumen vacío, `make up` deja `mongodb`, `backend` y `frontend` en `healthy` y `migrate` en `exited (0)` en unos 40 segundos, incluido el build. Se comprobó el 2026-12-06 en un proyecto aparte (ver [`makefile.md`](makefile.md#probar-en-un-proyecto-aparte)).

### Comprobar

```sh
make ps                                      # migrate: Exited (0)
curl http://127.0.0.1:5173/api/v1/health     # {"status":"ok"}, a través del proxy de Vite
make migrate-status                          # todas aplicadas
make logs s=backend
make down                                    # conserva el volumen mongo-data
```

- Los cambios en `backend/src` y `frontend/src` se recargan sin reconstruir. `tsx watch` reinicia el proceso dentro del contenedor y Vite recarga la página.
- `make up` reconstruye siempre, aunque solo hace falta si cambian `package.json`, el lockfile o el `Dockerfile`. Si cambian las dependencias, hay que borrar además el volumen anónimo de `node_modules`, que conserva las de la imagen anterior: `up -d --build --renew-anon-volumes <servicio>`.

### Problemas conocidos

- **`localhost:5173` no muestra el stack.** Compose publica los puertos solo en `127.0.0.1` (IPv4). Si otro proceso escucha en `[::1]:5173`, por ejemplo un `vite` lanzado fuera de Docker, un navegador que resuelva `localhost` a IPv6 llega a ese proceso y no al contenedor. Se comprueba con `ss -ltnp | grep 5173`.

Para borrar los datos de desarrollo se usa `make reset-db`, que hace falta, por ejemplo, para regenerar los ficheros de entorno:

- Para el stack y borra solo el volumen `mongo-data`, después de escribir `BORRAR`.
- Solo lo ejecuta una persona: los agentes tienen una regla `deny`.
- No se usa `down -v`, que borraría también los volúmenes anónimos.

## Producción

`docker-compose.yml` + `docker-compose.prod.yml`, proyecto `taskmk`. Las variables de interpolación salen de `infrastructure/.env` en el VPS (S-04, S-06), y los ficheros de secretos, de `ENV_DIR=/etc/taskmk` (ver [`environment.md`](environment.md)). El despliegue (`prod-deploy`) llega en la fase 10.

```
Internet ──80/443 TCP──► proxy (Caddy) ──edge──► frontend (nginx :8080) ──app──► backend :3000 ──data──► mongodb :27017
                                                                                                  migrate ──data──┘
```

### Servicios

| Servicio | Imagen | Redes | Puerto publicado | Health check | Espera a |
|---|---|---|---|---|---|
| `proxy` | `caddy` (registro, por digest) | `edge` | `80`, `443` (TCP, todas las interfaces) | API de administración (`127.0.0.1:2019/config/`) | `frontend` `healthy` |
| `frontend` | `ghcr.io/<owner>/taskmk-frontend:<IMAGE_TAG>` | `edge`, `app` | — | El de la imagen: `GET /` en 8080 | `backend` `healthy` |
| `backend` | `ghcr.io/<owner>/taskmk-backend:<IMAGE_TAG>` | `app`, `data` | — | `GET /health` en 3000 | `mongodb` `healthy` |
| `mongodb` | `mongo` (registro, por digest) | `data` | — | `mongosh` `ping` | — |
| `migrate` | `ghcr.io/<owner>/taskmk-migrate:<IMAGE_TAG>` | `data` | — | — (tarea puntual) | `mongodb` `healthy` |

- `proxy` es el **único** servicio con `ports` (REQ-I01).
- `IMAGE_TAG` y `GHCR_OWNER` (en minúsculas) son obligatorios: sin ellos, `docker compose config` falla con `Falta IMAGE_TAG…` o `Falta GHCR_OWNER…`. Lo mismo `DOMAIN` y `ACME_EMAIL`, que solo usa `proxy`.
- `migrate` está en `profiles: [tools]`: no arranca con `up`. Se ejecuta como paso explícito tras el backup (`--profile tools run --rm migrate`), y `backend` no lo espera.
- `backend`: `NODE_ENV=production`, `COOKIE_SECURE=true` y `TRUST_PROXY=2` en `environment:` (S-03). `APP_URL` sale de `backend.env`.
- Redes `app` y `data` con `internal: true` (C-21): `backend`, `mongodb` y `migrate` no tienen salida a Internet. Solo `edge` la tiene.
- Volúmenes nombrados: `mongo-data`, `caddy-data` (certificados y CA) y `caddy-config` (configuración autoguardada). El `Caddyfile` se monta en solo lectura.
- Sin código montado.

### Restricciones, límites y logs

| Servicio | `no-new-privileges` | `cap_drop: [ALL]` | `cap_add` | `read_only` | `tmpfs` | `pids_limit` | CPU | Memoria |
|---|---|---|---|---|---|---|---|---|
| `proxy` | Sí | Sí | `NET_BIND_SERVICE` | Sí | `/tmp` | 200 | 0,25 | 128 MB |
| `frontend` | Sí | Sí | — | Sí | `/tmp`, `/var/cache/nginx` | 200 | 0,25 | 128 MB |
| `backend` | Sí | Sí | — | Sí | `/tmp` | 200 | 1 | 512 MB |
| `migrate` | Sí | Sí | — | Sí | `/tmp` | 200 | 0,5 | 256 MB |
| `mongodb` | Sí | No | — | No | — | 500 | 1,5 | 2 GB |

- `proxy` y `migrate` no están en la base: sus restricciones se repiten en cada override (C-09).
- Límites de S-20, pensados para 2 vCPU y 4 GB; se ajustan al medir. `deploy.resources.limits.pids` repite `pids_limit`, porque Compose rechaza valores distintos.
- Logging `json-file` con `max-size: 10m` y `max-file: 5` en todos los servicios.
- `proxy` corre como root dentro del contenedor, como la imagen oficial, pero sin ninguna capacidad salvo `NET_BIND_SERVICE` y con el sistema de ficheros de solo lectura. Solo escribe en `caddy-data`, `caddy-config` y `/tmp`. Se comprobó el 2026-12-08 (V-09).

## E2E

`docker-compose.yml` + `docker-compose.e2e.yml`, proyecto `taskmk-e2e` (S-01). Lo levanta y lo borra `make e2e` (ver [`e2e.md`](e2e.md)).

```
Playwright / verify-edge ──https://localhost (127.0.0.1:443)──► proxy ──edge──► frontend ──app──► backend ──data──► mongodb
```

| Aspecto | Valor |
|---|---|
| Proyecto | `name: taskmk-e2e` en el override, y además `-p taskmk-e2e` en `make e2e`. Contenedores, redes y volúmenes llevan ese prefijo: nunca tocan los de `taskmk` |
| Imágenes | `build.target: prod`, etiquetadas como `ghcr.io/<GHCR_OWNER>/taskmk-{frontend,backend,migrate}:<IMAGE_TAG>`. `make e2e` usa `IMAGE_TAG=e2e` si no se define otra |
| `proxy` | La misma imagen, `Caddyfile`, health check y restricciones que en `prod`. `DOMAIN=localhost` y `ACME_EMAIL` de relleno, fijos en el override. Solo `127.0.0.1:443`: el 80 no se publica |
| `migrate` | Automático, antes de `backend` (`service_completed_successfully`), con las migraciones de la imagen: no monta la carpeta (S-02) |
| `backend` | `NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=2` y `APP_URL=https://localhost` en `environment:` (S-03) |
| Redes | `app` y `data` internas (C-21), como en `prod` |
| `ENV_DIR` | `./env/e2e`, con secretos propios generados por `make env-init` |
| Límites y logging | No: los de Docker por defecto |

`up --wait` termina bien aunque `migrate` salga con código 0 (V-14, comprobado el 2026-12-08).

## Caddy

`infrastructure/caddy/Caddyfile`, el mismo fichero en `prod` y `e2e` (S-31):

- Bloque global con `email {$ACME_EMAIL}` y `skip_install_trust`: la CA interna no intenta instalarse en el almacén del sistema, que es de solo lectura.
- `servers { protocols h1 h2 }`: solo TCP. Sin HTTP/3, Caddy no anuncia `Alt-Svc` hacia el 443/UDP, que no se publica.
- Sitio `{$DOMAIN}` con `encode zstd gzip`, las cabeceras de seguridad y `reverse_proxy frontend:8080`. Caddy redirige HTTP a HTTPS.
- Sin `trusted_proxies`: Caddy descarta el `X-Forwarded-For` del cliente y lo fija con la IP real de la conexión, y fija también `X-Forwarded-Proto`. nginx añade su salto y Express usa `TRUST_PROXY=2`.

### Cabeceras

| Cabecera | Valor |
|---|---|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` (sin `preload`, C-14) |
| `Content-Security-Policy` | `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `same-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |
| `Server` | Eliminada (`-Server`) |

`-Server` aplaza el bloque `header`: se aplica sobre la respuesta de nginx y **sustituye** las cabeceras que `helmet` ya pone en `/api` (CSP `default-src 'none'`, `nosniff`, `Referrer-Policy`), en lugar de duplicarlas. `verify-edge` comprueba que cada una llega una sola vez, también en `/api/…` (comprobado el 2026-12-08). nginx no define cabeceras de seguridad.

### Certificados

| Entorno | Emisor | Comprobado |
|---|---|---|
| `prod` | ACME (Let's Encrypt o ZeroSSL), con la cuenta `ACME_EMAIL`. Necesita el puerto 80 o el 443 accesibles y el DNS de `DOMAIN` apuntando al VPS | Fase 10 |
| `e2e` | CA interna de Caddy: con `DOMAIN=localhost` la usa sin `tls internal` (V-08). La raíz queda en `caddy-data`, en `/data/caddy/pki/authorities/local/root.crt` | 2026-12-08 |

- `ACME_EMAIL` vacío rompe el bloque global (`wrong argument count … after 'email'`, comprobado el 2026-12-08). Por eso es obligatorio en `prod` y tiene un valor de relleno en `e2e`.
- Nunca se versionan el dominio ni el email reales: van en `infrastructure/.env` del VPS.

### Actualizaciones de `caddy`

Dependabot (ecosistema `docker-compose` de `/infrastructure`) propone las nuevas versiones con 7 días de espera y cambia los dos overrides a la vez. Al fusionarlo, actualiza el registro de esta página y ejecuta `make e2e`.
