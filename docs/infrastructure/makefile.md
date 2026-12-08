# Makefile

El `Makefile` de la raíz es el punto de entrada único para personas, agentes y operación. Pone barreras entre desarrollo y producción (SEC-041). `make` o `make help` muestra la lista de comandos.

## Comandos

| Comando | Qué hace | Local | Producción | Agente |
|---|---|---|---|---|
| `make help` | Lista los comandos. Es el objetivo por defecto | Sí | Sí | Sí |
| `make env-init` | Ejecuta `infrastructure/scripts/env-init`: genera los ficheros de entorno de dev y E2E sin sobrescribir nada (ver [`environment.md`](environment.md)) | Sí | **Aborta** | Sí, sin leer el resultado |
| `make up` | `up -d --build --wait` de base + dev. `migrate` se ejecuta antes que `backend`, y el comando espera a que todo esté `healthy` | Sí | **Aborta** | Sí |
| `make down` | `down`. Nunca borra volúmenes | Sí | Sí, una persona | Sí |
| `make ps` | `ps -a`: incluye los servicios terminados, como `migrate` | Sí | Sí | Sí |
| `make logs [s=<servicio>]` | Últimas 200 líneas de un servicio o de todos. No sigue la salida (`-f`), para no bloquear a un agente | Sí | Sí | Sí |
| `make check` | `lint`, `typecheck` y `test` de `backend` y `frontend` | Sí | No aplica | Sí |
| `make test` | `test` de `backend` y `frontend` | Sí | No aplica | Sí |
| `make e2e` | E2E contra las imágenes `prod` en el proyecto desechable `taskmk-e2e`: build, `up --wait`, Playwright, `verify-edge` y `down -v` de ese proyecto (ver [`e2e.md`](e2e.md)). Con `E2E_NO_BUILD=1` no construye | Sí | **Aborta** | Sí |
| `make migrate` | Aplica las migraciones pendientes | Sí | **Aborta** | Sí |
| `make migrate-status` | Estado de las migraciones | Sí | Sí | Sí |
| `make migrate-create n=<nombre>` | Crea una migración, con tu uid y tu gid | Sí | **Aborta** | Sí |
| `make seed` | Datos de ejemplo: subcomando `seed` del CLI del backend | Sí | **Aborta** | Sí |
| `make backup` | Local: a `./backups/`. Producción: a S3. **Llega en la fase 9**: hoy aborta | Sí | Sí | Solo en local |
| `make restore f=<objeto>` | Restaura una copia. Es destructivo y pide confirmación. **Llega en la fase 9**: hoy aborta después de la confirmación | Sí | Sí, una persona | **Denegado** |
| `make reset-db` | Para el stack y borra el volumen `mongo-data`. Es destructivo y pide confirmación | Sí | **Aborta** | **Denegado** |
| `make admin-invite email=<email>` | Enlace de invitación `APP_URL/register#token=…` | Sí | Sí, una persona con `admin` | **Denegado** |
| `make admin-reset-password email=<email>` | Enlace `APP_URL/reset-password#token=…` | Sí | Sí, una persona | **Denegado** |
| `make admin-disable-user email=<email>` | Desactiva la cuenta y revoca sus sesiones | Sí | Sí, una persona | **Denegado** |
| `make admin-enable-user email=<email>` | Reactiva la cuenta | Sí | Sí, una persona | **Denegado** |
| `make prod-deploy` | Despliegue en el VPS, solo desde `taskmk-deploy`. **Llega en la fase 10**: hoy aborta después de las guardas | **Aborta** | Sí | **Denegado** |

«Denegado» significa que hay una regla `deny` en `.claude/settings.json` (ver [`devcontainer.md`](devcontainer.md)). Esos comandos los ejecuta siempre una persona. Un agente tampoco debe llegar a ellos por otro camino (`bash -c`, variables delante, llamando a Docker directamente…).

## Qué ficheros de Compose usa

- **En local:** `-f infrastructure/docker-compose.yml -f infrastructure/docker-compose.dev.yml --project-directory infrastructure`. `ENV_DIR` y el resto de variables salen de `infrastructure/.env`. Si falta ese fichero y `ENV_DIR` no está definida, el comando aborta y pide `make env-init`.
- **En el VPS:** si `COMPOSE_FILE` está definida, se respeta y el `Makefile` no añade `-f` (S-05).
- **En `make e2e`:** `-p taskmk-e2e --env-file infrastructure/env/e2e/compose.env -f infrastructure/docker-compose.yml -f infrastructure/docker-compose.e2e.yml --project-directory infrastructure`, con `ENV_DIR=./env/e2e`. Ignora `COMPOSE_FILE`, `COMPOSE_PROJECT_NAME` y `COMPOSE_PROFILES` del entorno, para no tocar nunca el proyecto `taskmk` (S-01, ver [`e2e.md`](e2e.md)).
- Salvo en `make e2e`, el `Makefile` no fija el nombre del proyecto ni `ENV_DIR`. Se aplica la precedencia normal de Compose: el entorno prevalece sobre `name: taskmk` y sobre `infrastructure/.env`. Así se puede probar en un proyecto desechable sin tocar el de desarrollo (ver [Probar en un proyecto aparte](#probar-en-un-proyecto-aparte)).
- Las órdenes de `migrate` llevan `--profile tools`. En `dev` no cambia nada; en producción, `migrate` está en ese perfil (fase 7).
- El `Makefile` se puede ejecutar desde cualquier directorio (`make -C <repo>` o `make -f <repo>/Makefile`): cada receta empieza en la raíz del repositorio.

## Guardas

Se comprueban **antes** de tocar Docker o cualquier fichero. Si una guarda aborta, explica el motivo y termina con un código distinto de 0 (make devuelve 2).

- **Comandos solo de desarrollo:** `up`, `seed`, `reset-db`, `e2e`, `migrate`, `migrate-create` y `env-init` abortan si:
  - `TASKMK_ENV=production` (C-18); o
  - existe `/etc/taskmk`, aunque `TASKMK_ENV` falte (S-05). Así, una sesión del VPS sin la variable también falla de forma segura.
- **`prod-deploy`:**
  - aborta salvo que `TASKMK_ENV` sea exactamente `production`. Aquí `/etc/taskmk` no basta: el fallo seguro va en el otro sentido;
  - exige además `IMAGE_TAG` con un SHA completo (`^[0-9a-f]{40}$`), igual que `taskmk-deploy`.
- **Robustez:**
  - Cada receta es una sola orden de bash con `set -euo pipefail`, y la guarda forma parte de esa orden. No es un prerrequisito de make, porque `make -i`, `make -k` o `MAKEFLAGS=-i` ignorarían su fallo y ejecutarían el comando.
  - No se usa `.ONESHELL`.
  - `make up TASKMK_ENV=development` sí cambia la variable. En el VPS lo sigue parando `/etc/taskmk`.

## Confirmaciones

`reset-db` y `restore` piden escribir una palabra:

| Comando | Palabra |
|---|---|
| `make reset-db` | `BORRAR` |
| `make restore f=<objeto>` | `RESTAURAR` |

- Si no hay terminal interactiva (`[ -t 0 ]` falla, por ejemplo con `</dev/null`, en CI o desde un agente), abortan sin preguntar.
- Una respuesta vacía o distinta también aborta. No se ha hecho nada.
- `reset-db`:
  - averigua el proyecto de Compose (por defecto, `taskmk`), lo muestra en la pregunta y, tras la confirmación, ejecuta `down`;
  - borra **solo** el volumen con las etiquetas `com.docker.compose.project=<proyecto>` y `com.docker.compose.volume=mongo-data`. No toca los volúmenes anónimos de `node_modules` ni los de otros proyectos;
  - el siguiente `make up` crea el volumen vacío, `init.js` crea los usuarios y `migrate` aplica las migraciones.

## Parámetros

| Parámetro | Comandos | Validación |
|---|---|---|
| `email` | `admin-*` | Obligatorio. `^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$`, como máximo 254 caracteres |
| `n` | `migrate-create` | Obligatorio. `^[a-z0-9]+(-[a-z0-9]+)*$`, como máximo 64 caracteres. No puede empezar por `-`, para que no llegue a `migrate-mongo` como una opción |
| `s` | `logs` | Opcional. `^[a-z][a-z0-9-]*$` |
| `f` | `restore` | Obligatorio. `^[A-Za-z0-9._/-]+$`, sin `..` y sin `-` al principio |

- Si falta un parámetro obligatorio o no es válido, el comando aborta con un mensaje de uso antes de llegar a Docker.
- Make nunca expande el valor y el shell nunca lo interpola sin comillas:
  - el `Makefile` lo lee con `$(value …)` y lo pasa entre comillas simples escapadas;
  - además, `unexport` impide que make lo exporte. Una variable exportada se expande, y `email=$(shell …)` ejecutaría código aunque la receta no la usara.

## `check` y `test`

- Corren con el Node del devcontainer o del host, no en contenedores. `mongodb-memory-server` no funciona en Alpine (C-01).
- Exigen Node 26 y abortan con otra versión.
- Si falta `node_modules` en un paquete, ejecutan antes `npm ci --ignore-scripts` y, si la lista no está vacía, `npm rebuild <lista>` (V-03).
  - Las listas son `BACKEND_INSTALL_SCRIPTS` y `FRONTEND_INSTALL_SCRIPTS`, al principio del `Makefile`. Hoy están vacías.
  - Se cambian a la vez que [`docs/backend/stack.md`](../backend/stack.md) y [`docs/frontend/stack.md`](../frontend/stack.md).
- Ejecutan todos los scripts de los dos paquetes, aunque alguno falle, e imprimen un resumen. El código de salida es distinto de 0 si algo falló.
- No necesitan Docker.

## CLI del backend

`admin-*` y `seed` ejecutan el CLI en el contenedor `backend` en marcha, con `docker compose exec -T` (S-09, `plan-backend` D-13):

| Entorno | Orden |
|---|---|
| Desarrollo | `npx --no tsx src/cli/index.ts <subcomando> [email]` |
| Producción (`TASKMK_ENV=production` o `/etc/taskmk`) | `node dist/cli/index.js <subcomando> <email>` |

- `--no` impide que `npx` descargue `tsx` si faltara en el contenedor.
- `seed` solo existe en desarrollo.
- El enlace sale por stdout, solo, en una línea; los logs del CLI y los mensajes de make van por stderr.
- Hace falta el stack levantado (`make up`).

**Estado:** el CLI llega con BE-F4 (hito H6) y `seed` con D-12. Hasta entonces, `make admin-*` y `make seed` fallan con un error de `tsx`, `Cannot find module '/app/src/cli/index.ts'` (`ERR_MODULE_NOT_FOUND`), y un código distinto de 0.

## Comandos de fases posteriores

| Comando | Fase | Hoy |
|---|---|---|
| `make backup` | 9 | Aborta con el mismo mensaje (fase 9) |
| `make restore f=…` | 9 | Valida `f`, pide la confirmación y luego aborta (fase 9) |
| `make prod-deploy` | 10 | Guardas de `TASKMK_ENV` e `IMAGE_TAG` y luego aborta (fase 10) |

Cada fase sustituye el aviso por la implementación y actualiza esta tabla.

## Probar en un proyecto aparte

Para probar `make up` desde un volumen vacío sin tocar el proyecto `taskmk`:

```sh
W="$(mktemp -d)"
mkdir -p "$W/infra/scripts" "$W/infra/env"
cp infrastructure/scripts/env-init "$W/infra/scripts/"
cp infrastructure/env/*.env.example "$W/infra/env/"
"$W/infra/scripts/env-init"          # secretos nuevos, solo para la prueba

export COMPOSE_PROJECT_NAME=taskmk-inf6-test ENV_DIR="$W/infra/env"
make up && make ps && make migrate-status && make down
```

- Los puertos de `dev` son fijos, así que el proyecto `taskmk` no puede estar levantado a la vez.
- Para limpiar, con las mismas variables:
  1. `docker compose -p taskmk-inf6-test -f infrastructure/docker-compose.yml -f infrastructure/docker-compose.dev.yml --project-directory infrastructure down -v --rmi local`.
  2. Borra los volúmenes anónimos de `node_modules` que creó la prueba: compruébalos antes con `docker volume inspect`.
  3. Borra `"$W"`.
- `down -v` se ejecuta **solo** sobre el proyecto de prueba, nunca sobre `taskmk`.
