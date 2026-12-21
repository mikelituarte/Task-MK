# Task-MK

Aplicación para la gestión y el seguimiento de tareas en el desarrollo de aplicaciones.

Monorepo con `frontend/`, `backend/` e `infrastructure/` (Docker Compose, Caddy y MongoDB).

## Documentación

Toda la documentación está en [`docs/`](docs/):

- [`docs/frontend/`](docs/frontend/): [stack, dependencias y herramientas](docs/frontend/stack.md), [núcleo HTTP](docs/frontend/http-client.md), [armazón de la aplicación](docs/frontend/app-shell.md), [módulo `auth`](docs/frontend/auth.md), [módulo `projects`](docs/frontend/projects.md), [módulo `tasks`](docs/frontend/tasks.md)
- [`docs/backend/`](docs/backend/): [stack, dependencias e imagen](docs/backend/stack.md), [núcleo transversal](docs/backend/core.md), [persistencia y migraciones](docs/backend/persistence.md), [autenticación y sesión](docs/backend/authentication.md), [OpenAPI](docs/backend/openapi.yaml)
- [`docs/infrastructure/`](docs/infrastructure/): [devcontainer](docs/infrastructure/devcontainer.md), [ficheros de entorno y `env-init`](docs/infrastructure/environment.md), [MongoDB](docs/infrastructure/mongodb.md), [convenciones y migraciones](docs/infrastructure/conventions.md), [stack de Compose, producción y Caddy](docs/infrastructure/stack.md), [`Makefile`](docs/infrastructure/makefile.md), [E2E y `verify-edge`](docs/infrastructure/e2e.md)
- [`docs/security/`](docs/security/)
- [`docs/deployment/`](docs/deployment/): [secretos de producción](docs/deployment/secrets.md)

## Seguridad

Los avisos de vulnerabilidades van por el canal privado descrito en [`SECURITY.md`](SECURITY.md), nunca por *issues* públicos.

## Regla del repositorio público: sin datos operativos

Este repositorio es público. No se versiona nada que solo deba conocer quien opera el servicio:

- la IP o el nombre del VPS;
- los usuarios reales del servidor;
- el bucket de backups y sus rutas reales;
- las cuentas de proveedores (VPS, almacenamiento, logs, alertas);
- el dominio real.

La documentación de [`docs/deployment/`](docs/deployment/) usa marcadores como `<DOMAIN>` y `<VPS_HOST>`.
El dominio real solo existe en la variable `DOMAIN` del *environment* `production` de GitHub.
