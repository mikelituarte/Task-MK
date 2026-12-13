# syntax=docker/dockerfile:1
#
# Imagen del devcontainer de los agentes (plan-infrastructure, fase 2, tarea 1).
#
# - Debian (glibc), no Alpine: `make check` y `mongodb-memory-server` corren aquí (C-01, V-10).
# - Node 26 (C-02, decidido 2026-11-09).
# - Docker propio (docker-in-docker) y Compose v2 los instala la feature declarada en
#   devcontainer.json. Nunca se monta el socket de Docker del host.
# - La salida a Internet no se controla aquí, sino en la red de compose.yaml (tarea 2):
#   este contenedor solo está en una red `internal` y sale por el proxy `egress`.
#
# Base `-slim` fijada por digest el 2026-11-21: la imagen completa trae compiladores y
# bibliotecas de desarrollo que no se usan y acumulan vulnerabilidades. Si una dependencia
# nativa necesita compilarse en `npm ci`, se añade `build-essential` abajo.
# Va escrita en el FROM, sin ARG, para que Dependabot pueda actualizarla.
FROM node:26-trixie-slim@sha256:e6bedef217677b276c591795e169840edd9096dbf13f29df8ef8d1856b8820bc

# Versión exacta de Claude Code, aprobada el 2026-11-11. Cambiarla exige aprobación humana.
# Vacía, no se instala. Se instala como root, fuera del alcance de escritura del agente.
ARG CLAUDE_CODE_VERSION=2.1.322

# Herramientas base. `gh` sale del repositorio de Debian (firmado por Debian), sin
# añadir orígenes de paquetes de terceros ni `curl | sh`.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      git \
      make \
      gh \
      jq \
      less \
      procps \
      iproute2 \
      netcat-openbsd \
      chromium \
 && rm -rf /var/lib/apt/lists/*

# Chromium de Debian para Playwright (FE-F4, vía (a), aprobada el 2026-12-13): la descarga del
# navegador de Playwright redirige a storage.googleapis.com, fuera de la lista de salida.
# `playwright.config.ts` lo lanza con `executablePath` y `make e2e` no descarga nada si la
# variable existe. Viene firmado por Debian y se actualiza al reconstruir la imagen.
ENV E2E_CHROMIUM_PATH=/usr/bin/chromium

# `--ignore-scripts` (SEC-009) y después solo el postinstall de Claude Code, que enlaza el
# binario nativo del paquete opcional de la plataforma: lista explícita, como pide C-03.
RUN if [ -n "${CLAUDE_CODE_VERSION}" ]; then \
      npm install -g --ignore-scripts "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
      && cd "$(npm root -g)/@anthropic-ai/claude-code" \
      && node install.cjs \
      && claude --version \
      && npm cache clean --force; \
    else \
      echo "AVISO: CLAUDE_CODE_VERSION vacío; Claude Code no se instala en la imagen." >&2; \
    fi

# Git usa siempre el token de la GitHub App (GH_TOKEN, S-24) a través de `gh`, a nivel de
# sistema. Ninguna credencial personal del host debe sustituirlo (ver
# docs/infrastructure/devcontainer.md, «Ajustes del host»).
# - La identidad del bot la fijan las variables GIT_* de compose.yaml, que prevalecen sobre
#   el `.git/config` del repositorio montado; `user.*` de sistema es solo el valor de reserva.
# - `insteadOf` convierte los remotos SSH del host (incluido un alias de ~/.ssh/config) a
#   HTTPS: dentro no hay cliente SSH ni claves.
RUN git config --system credential.https://github.com.helper '' \
 && git config --system --add credential.https://github.com.helper '!gh auth git-credential' \
 && git config --system safe.directory /workspaces/Task-MK \
 && git config --system user.name 'taskmk-agents-mikelituarte[bot]' \
 && git config --system user.email '354595613+taskmk-agents-mikelituarte[bot]@users.noreply.github.com' \
 && git config --system --add url.https://github.com/.insteadOf 'git@github.com:' \
 && git config --system --add url.https://github.com/.insteadOf 'ssh://git@github.com/' \
 && git config --system --add url.https://github.com/.insteadOf 'git@github-mikelituarte:'

# Directorios del usuario `node` que se montan como volúmenes nombrados: se crean aquí
# para que el volumen herede el propietario.
RUN mkdir -p /home/node/.claude /home/node/.docker \
 && chown -R node:node /home/node/.claude /home/node/.docker

# Proxy para los contenedores y builds del Docker interno: el cliente de Docker inyecta
# estas variables. Usa la IP fija del proxy porque el DNS interno de Docker no resuelve
# `egress` desde los contenedores anidados. Es solo comodidad: sin el proxy no hay ruta.
COPY --chown=node:node docker-client-config.json /home/node/.docker/config.json

COPY --chmod=0755 verify-isolation.sh /usr/local/bin/taskmk-verify-isolation
