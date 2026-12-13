# Makefile de Task-MK (plan-infrastructure, fase 6; §7.9).
# Punto de entrada único para desarrollo y operación. Documentación:
# docs/infrastructure/makefile.md.
#
# Reglas de diseño:
# - Cada receta es una sola orden de bash (líneas unidas con \), con
#   set -euo pipefail. Las guardas van dentro de esa misma orden, no como
#   prerrequisitos: así `make -i` o `make -k` no pueden saltárselas.
# - Los parámetros (email, n, s, f) nunca se expanden en make ni se interpolan
#   sin comillas: se toman con $(value …), llegan al shell entre comillas
#   simples y se validan con una expresión regular antes de usarlos.
# - Producción: TASKMK_ENV=production o la existencia de /etc/taskmk (S-05).

SHELL := bash
.SHELLFLAGS := -euo pipefail -c
.DEFAULT_GOAL := help
MAKEFLAGS += --no-builtin-rules --no-builtin-variables --no-print-directory

MAKEFILE_PATH := $(abspath $(lastword $(MAKEFILE_LIST)))
ROOT := $(patsubst %/,%,$(dir $(MAKEFILE_PATH)))

# Paquetes que necesitan su script de instalación (V-03): `npm rebuild <lista>`
# tras `npm ci --ignore-scripts`. Hoy vacías (docs/backend/stack.md y
# docs/frontend/stack.md). Se cambian a la vez que esos documentos.
BACKEND_INSTALL_SCRIPTS :=
FRONTEND_INSTALL_SCRIPTS :=

# Sin export: una variable de la línea de órdenes que se exporta se expande,
# y `email=$(shell …)` ejecutaría código aunque la receta no la use.
unexport email n s f

# shq: texto entre comillas simples para el shell.
shq = '$(subst ','"'"',$(1))'
# param: valor literal de un parámetro, sin expandir, entre comillas simples.
param = '$(subst ','"'"',$(value $(1)))'

# --- Funciones de shell comunes ----------------------------------------------

SH_DIE = die() { printf 'make %s: %s\n' "$$target" "$$*" >&2; exit 1; }

SH_PRODUCTION = is_production() { [[ "$${TASKMK_ENV:-}" == production || -e /etc/taskmk ]]; }

SH_GUARD = guard_not_production() { \
  if [[ "$${TASKMK_ENV:-}" == production ]]; then die "abortado: TASKMK_ENV=production y este comando no se ejecuta en producción. No se ha hecho nada."; fi; \
  if [[ -e /etc/taskmk ]]; then die "abortado: existe /etc/taskmk y se trata como producción aunque TASKMK_ENV no esté definida (S-05). No se ha hecho nada."; fi; }

SH_CONFIRM = confirm() { \
  [[ -t 0 ]] || die "abortado: hace falta una terminal interactiva para confirmar. No se ha hecho nada."; \
  printf '%s\nEscribe %s para continuar: ' "$$2" "$$1" >&2; \
  local answer=''; read -r answer || true; \
  [[ "$$answer" == "$$1" ]] || die "abortado: confirmación incorrecta. No se ha hecho nada."; }

# En el VPS, COMPOSE_FILE fija los ficheros (S-05). En local, base + dev.
SH_COMPOSE = compose() { \
  if [[ -n "$${COMPOSE_FILE:-}" ]]; then docker compose "$$@"; return; fi; \
  [[ -n "$${ENV_DIR:-}" || -f infrastructure/.env ]] || die "falta infrastructure/.env. Ejecuta antes: make env-init"; \
  docker compose -f infrastructure/docker-compose.yml -f infrastructure/docker-compose.dev.yml --project-directory infrastructure "$$@"; }

SH_NOT_AVAILABLE = not_available() { die "todavía no está disponible: llega en la fase $$1 del plan de infraestructura. No se ha hecho nada."; }

SH_EMAIL = require_email() { \
  local re='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$$'; \
  [[ -n "$$1" ]] || die "falta el parámetro email. Uso: make $$target email=<email>"; \
  (( $${\#1} <= 254 )) && [[ "$$1" =~ $$re ]] || die "email no válido. Uso: make $$target email=<email>"; }

# CLI del backend (S-09, plan-backend D-13). --no: npx nunca descarga tsx.
SH_CLI = backend_cli() { \
  if is_production; then compose exec -T backend node dist/cli/index.js "$$@"; \
  else compose exec -T backend npx --no tsx src/cli/index.ts "$$@"; fi; }

SH_NODE = require_node26() { \
  command -v node >/dev/null 2>&1 || die "no se encuentra node. make check y make test necesitan Node 26 en el devcontainer o el host."; \
  local v; v="$$(node --version)"; \
  [[ "$$v" =~ ^v26\. ]] || die "se necesita Node 26 y la versión instalada es $$v."; }

SH_INSTALL = install_deps() { \
  local pkg="$$1" list="$$2"; \
  [[ -d "$$pkg/node_modules" ]] && return 0; \
  printf '\n==> %s: falta node_modules; npm ci --ignore-scripts\n' "$$pkg"; \
  (cd "$$pkg" && npm ci --ignore-scripts) || return 1; \
  if [[ -n "$$list" ]]; then (cd "$$pkg" && npm rebuild $$list) || return 1; fi; }

# Ejecuta los scripts indicados en backend y frontend. Un fallo no detiene el
# resto: al final se imprime un resumen y el código es 1 si algo falló.
SH_PACKAGES = run_packages() { \
  require_node26; \
  local status=0 pkg list script; local -a summary=(); \
  for pkg in backend frontend; do \
    case "$$pkg" in backend) list=$(call shq,$(BACKEND_INSTALL_SCRIPTS)) ;; frontend) list=$(call shq,$(FRONTEND_INSTALL_SCRIPTS)) ;; esac; \
    if ! install_deps "$$pkg" "$$list"; then summary+=("$$pkg: instalación FALLIDA"); status=1; continue; fi; \
    for script in "$$@"; do \
      printf '\n==> %s: npm run %s\n' "$$pkg" "$$script"; \
      if (cd "$$pkg" && npm run "$$script"); then summary+=("$$pkg $$script: OK"); else summary+=("$$pkg $$script: FALLIDO"); status=1; fi; \
    done; \
  done; \
  printf '\nResumen:\n'; printf '  %s\n' "$${summary[@]}"; \
  return "$$status"; }

# --- E2E (fase 7; §6.3) ----------------------------------------------------------
# Proyecto desechable taskmk-e2e (S-01). El proyecto, los ficheros de Compose y
# ENV_DIR se fijan aquí y no se heredan del entorno (COMPOSE_FILE, ENV_DIR…), para
# que make e2e nunca toque el proyecto taskmk de desarrollo.
E2E_PROJECT := taskmk-e2e
E2E_BASE_URL := https://localhost
# Usuario de Playwright (S-12): critical-flow lo registra con el enlace de un solo
# uso. La contraseña es efímera (48 caracteres hex) y nunca se imprime.
E2E_INVITE_EMAIL := e2e-user@example.com

SH_E2E = e2e_compose() { \
  env -u COMPOSE_FILE -u COMPOSE_PROJECT_NAME -u COMPOSE_PROFILES \
    ENV_DIR=./env/e2e IMAGE_TAG="$${IMAGE_TAG:-e2e}" \
    docker compose -p $(E2E_PROJECT) --env-file infrastructure/env/e2e/compose.env \
      -f infrastructure/docker-compose.yml -f infrastructure/docker-compose.e2e.yml \
      --project-directory infrastructure "$$@"; }; \
  e2e_cleanup() { \
    local status=$$?; trap - EXIT; set +e; \
    if (( status != 0 )); then \
      printf '\n==> make e2e falló (código %s). Estado y logs de %s:\n' "$$status" $(E2E_PROJECT) >&2; \
      e2e_compose ps -a >&2; e2e_compose logs --no-color --tail=200 >&2; \
    fi; \
    printf '\n==> down -v del proyecto %s\n' $(E2E_PROJECT); \
    e2e_compose down -v --remove-orphans || { printf 'make e2e: falló down -v de %s\n' $(E2E_PROJECT) >&2; (( status != 0 )) || status=1; }; \
    exit "$$status"; }; \
  run_e2e() { \
    local f missing=0 pw_status=0 edge_status=0 invite_email invite_url user_password; \
    for f in backend.env mongodb.env migrate.env compose.env; do [[ -f "infrastructure/env/e2e/$$f" ]] || missing=1; done; \
    if (( missing )); then printf '==> faltan ficheros en infrastructure/env/e2e: make env-init\n'; infrastructure/scripts/env-init; fi; \
    trap e2e_cleanup EXIT; \
    printf '==> Proyecto %s: se borran restos de una ejecución anterior\n' $(E2E_PROJECT); \
    e2e_compose down -v --remove-orphans; \
    if [[ "$${E2E_NO_BUILD:-}" == 1 ]]; then printf '==> E2E_NO_BUILD=1: se usan las imágenes ya cargadas\n'; \
    else printf '==> Build de los targets prod\n'; e2e_compose build; fi; \
    printf '==> up --wait\n'; \
    e2e_compose up -d --no-build --wait --wait-timeout 300; \
    printf '\n==> Invitación por CLI (S-12)\n'; \
    invite_email=$(E2E_INVITE_EMAIL); \
    user_password="$$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"; \
    invite_url="$$(e2e_compose exec -T backend node dist/cli/index.js invite-user "$$invite_email")"; \
    [[ "$$invite_url" =~ ^$(E2E_BASE_URL)/register\#token=[A-Za-z0-9_-]+$$ ]] || die "invite-user no devolvió un enlace válido."; \
    printf 'Enlace generado para %s (no se imprime).\n' "$$invite_email"; \
    if [[ -n "$$(find frontend/e2e -type f \( -name '*.spec.*' -o -name '*.test.*' \) -print -quit 2>/dev/null)" ]]; then \
      printf '\n==> Playwright contra %s\n' $(E2E_BASE_URL); \
      require_node26; \
      install_deps frontend $(call shq,$(FRONTEND_INSTALL_SCRIPTS)); \
      if [[ -n "$${E2E_CHROMIUM_PATH:-}" ]]; then printf 'Chromium del sistema: %s (sin descarga)\n' "$$E2E_CHROMIUM_PATH"; fi; \
      (cd frontend && { [[ -n "$${E2E_CHROMIUM_PATH:-}" ]] || npx --no playwright install chromium; } && \
        E2E_BASE_URL=$(E2E_BASE_URL) E2E_INVITE_URL="$$invite_url" E2E_INVITE_EMAIL="$$invite_email" \
        E2E_USER_PASSWORD="$$user_password" npm run test:e2e) || pw_status=$$?; \
    else \
      printf '\nAVISO: no hay tests en frontend/e2e/: Playwright omitido (llegan con FE-F4, H5).\n' >&2; \
    fi; \
    printf '\n==> verify-edge\n'; \
    VERIFY_EDGE_PROJECT=$(E2E_PROJECT) infrastructure/scripts/verify-edge || edge_status=$$?; \
    (( pw_status == 0 )) || printf 'make e2e: Playwright falló (código %s)\n' "$$pw_status" >&2; \
    (( edge_status == 0 )) || printf 'make e2e: verify-edge falló (código %s)\n' "$$edge_status" >&2; \
    (( pw_status == 0 && edge_status == 0 )); }

# Prólogo de cada receta: nombre del objetivo, raíz del repositorio y funciones.
SH = target=$@; cd $(call shq,$(ROOT)); \
  $(SH_DIE); $(SH_PRODUCTION); $(SH_GUARD); $(SH_CONFIRM); $(SH_COMPOSE); \
  $(SH_NOT_AVAILABLE); $(SH_EMAIL); $(SH_CLI); $(SH_NODE); $(SH_INSTALL); $(SH_PACKAGES)

.PHONY: help up down ps logs check test e2e migrate migrate-status migrate-create \
  seed backup restore reset-db admin-invite admin-reset-password \
  admin-disable-user admin-enable-user prod-deploy env-init

# --- Ayuda ---------------------------------------------------------------------

help: ## Lista los comandos (objetivo por defecto)
	@printf 'Uso: make <comando> [parámetro=valor]\n\n'; \
	awk 'BEGIN { FS = ":[^#]*## " } /^[a-z][a-z0-9-]*:[^#]*## / { printf "  %-22s %s\n", $$1, $$2 }' $(call shq,$(MAKEFILE_PATH)); \
	printf '\nDocumentación: docs/infrastructure/makefile.md\n'

# --- Entorno de desarrollo -----------------------------------------------------

env-init: ## Genera los ficheros de entorno locales; no sobrescribe nada. Aborta en producción
	@$(SH); guard_not_production; \
	infrastructure/scripts/env-init

up: ## Construye y levanta base + dev, con migraciones, y espera a healthy. Aborta en producción
	@$(SH); guard_not_production; \
	compose up -d --build --wait

down: ## Para el entorno (nunca borra volúmenes)
	@$(SH); compose down

ps: ## Estado de los servicios, incluidos los terminados (migrate)
	@$(SH); compose ps -a

logs: ## [s=<servicio>] Últimas 200 líneas de logs, de un servicio o de todos
	@$(SH); svc=$(call param,s); args=(); \
	if [[ -n "$$svc" ]]; then \
	  [[ "$$svc" =~ ^[a-z][a-z0-9-]*$$ ]] || die "servicio no válido. Uso: make logs [s=<servicio>]"; \
	  args+=("$$svc"); \
	fi; \
	compose logs --tail=200 "$${args[@]}"

# --- Calidad (Node 26 local, no en contenedores: C-01) ------------------------

check: ## lint, typecheck y test de backend y frontend con el Node local
	@$(SH); run_packages lint typecheck test

test: ## Tests de backend y frontend con el Node local
	@$(SH); run_packages test

e2e: ## E2E contra las imágenes prod en el proyecto taskmk-e2e (lo borra al terminar). Aborta en producción
	@$(SH); guard_not_production; \
	$(SH_E2E); \
	run_e2e

# --- Migraciones ---------------------------------------------------------------

migrate: ## Aplica las migraciones pendientes. Aborta en producción
	@$(SH); guard_not_production; \
	compose --profile tools run --rm migrate up

migrate-status: ## Estado de las migraciones
	@$(SH); compose --profile tools run --rm migrate status

migrate-create: ## n=<nombre> Crea una migración con tu uid. Aborta en producción
	@$(SH); guard_not_production; \
	name=$(call param,n); \
	[[ -n "$$name" ]] || die "falta el parámetro n. Uso: make migrate-create n=<nombre-en-minusculas-con-guiones>"; \
	(( $${#name} <= 64 )) && [[ "$$name" =~ ^[a-z0-9]+(-[a-z0-9]+)*$$ ]] || die "nombre no válido: solo minúsculas, cifras y guiones, sin guion al principio ni al final, hasta 64 caracteres."; \
	compose --profile tools run --rm --no-deps --user "$$(id -u):$$(id -g)" migrate create "$$name"

# --- Datos ---------------------------------------------------------------------

seed: ## Datos de ejemplo (subcomando seed del CLI del backend). Aborta en producción
	@$(SH); guard_not_production; \
	compose exec -T backend npx --no tsx src/cli/index.ts seed

backup: ## Copia de seguridad: local a ./backups/, producción a S3 (fase 9)
	@$(SH); not_available 9

restore: ## f=<objeto> Restaura una copia. Destructivo: pide confirmación (fase 9)
	@$(SH); obj=$(call param,f); \
	[[ -n "$$obj" ]] || die "falta el parámetro f. Uso: make restore f=<objeto>"; \
	[[ "$$obj" =~ ^[A-Za-z0-9._/-]+$$ && "$$obj" != -* && "$$obj" != *..* ]] || die "objeto no válido: solo letras, cifras, '.', '_', '/' y '-', sin '..' ni '-' al principio."; \
	confirm RESTAURAR "Se restaurará la copia $$obj sobre la base de datos actual. Es destructivo."; \
	not_available 9

reset-db: ## Para el stack y borra el volumen mongo-data. Destructivo: pide confirmación. Aborta en producción
	@$(SH); guard_not_production; \
	project="$$(compose config --no-env-resolution --no-interpolate | sed -n 's/^name: //p' | head -n 1)"; \
	[[ "$$project" =~ ^[a-z0-9][a-z0-9_-]*$$ ]] || die "no se pudo determinar el proyecto de Compose."; \
	confirm BORRAR "Se parará el proyecto $$project y se borrará su volumen mongo-data, con todos los datos de desarrollo."; \
	compose down; \
	vols="$$(docker volume ls -q --filter "label=com.docker.compose.project=$$project" --filter label=com.docker.compose.volume=mongo-data)"; \
	if [[ -z "$$vols" ]]; then printf 'make %s: el proyecto %s no tiene volumen mongo-data; no hay nada que borrar.\n' "$$target" "$$project"; exit 0; fi; \
	docker volume rm $$vols; \
	printf 'make %s: borrado. make up lo recrea vacío y aplica las migraciones.\n' "$$target"

# --- Administración (CLI del backend; solo personas) ---------------------------

admin-invite: ## email=<email> Enlace de invitación (APP_URL/register#token=…)
	@$(SH); email=$(call param,email); require_email "$$email"; \
	backend_cli invite-user "$$email"

admin-reset-password: ## email=<email> Enlace de cambio de contraseña
	@$(SH); email=$(call param,email); require_email "$$email"; \
	backend_cli reset-password "$$email"

admin-disable-user: ## email=<email> Desactiva la cuenta y revoca sus sesiones
	@$(SH); email=$(call param,email); require_email "$$email"; \
	backend_cli disable-user "$$email"

admin-enable-user: ## email=<email> Reactiva la cuenta
	@$(SH); email=$(call param,email); require_email "$$email"; \
	backend_cli enable-user "$$email"

# --- Producción ----------------------------------------------------------------

prod-deploy: ## Despliegue en el VPS, solo desde taskmk-deploy (fase 10). Aborta fuera de producción
	@$(SH); \
	[[ "$${TASKMK_ENV:-}" == production ]] || die "abortado: solo se ejecuta con TASKMK_ENV=production (en el VPS, desde taskmk-deploy). No se ha hecho nada."; \
	[[ "$${IMAGE_TAG:-}" =~ ^[0-9a-f]{40}$$ ]] || die "abortado: IMAGE_TAG debe ser el SHA completo (40 caracteres hexadecimales). No se ha hecho nada."; \
	not_available 10
