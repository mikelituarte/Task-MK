# Stack de Docker Compose

Ficheros en `infrastructure/`:

| Fichero | Uso |
|---|---|
| `docker-compose.yml` | Base: servicios, redes, volumen, health checks y restricciones. Sin `ports:`. No se usa solo |
| `docker-compose.dev.yml` | Desarrollo: build local (`target: dev`), código montado, `migrate` automático y puertos en `127.0.0.1` |
| `docker-compose.prod.yml`, `docker-compose.e2e.yml` | Producción y E2E, con `proxy` (Caddy). Llegan en la fase 7 |

## Registro de imágenes base

Todas se fijan por digest y las actualiza Dependabot con 7 días de espera. Al cambiar una, se actualiza esta tabla.

| Imagen | Versión | Digest | Consultado | Dónde |
|---|---|---|---|---|
| `mongo` | 8.0.38 | `sha256:479e85ced54ffb8a40dade1dcde2da2a9ae858515b9415e9cc54bfb8f0575d01` | 2026-11-23 | `docker-compose.yml` (`mongodb`) |
| `node` | 26-alpine (Node 26.13.1) | `sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5` | 2026-11-23 | `infrastructure/mongodb/Dockerfile` (`migrate`), `backend/Dockerfile` y `frontend/Dockerfile` (`deps`, `dev`, `build`) |
| `nginxinc/nginx-unprivileged` | 1.30.6-alpine (nginx 1.30.6, Alpine 3.24.2) | `sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03` | 2026-12-06 (imagen del 2026-10-19) | `frontend/Dockerfile` (`prod`) |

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
