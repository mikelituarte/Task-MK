# Imagen del frontend de Task-MK (plan-frontend F1). Contexto: frontend/.
# Etapas: deps → dev (desarrollo) y deps → build → prod (producción).
# Funciona con read_only, cap_drop: [ALL], no-new-privileges y tmpfs en /tmp (y /var/cache/nginx en prod).

# node:26-alpine (Node 26.13.1), la misma base y digest que docs/infrastructure/stack.md.
FROM node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# --ignore-scripts siempre (D-03). Lista explícita de paquetes cuyos scripts se ejecutan
# después con `npm rebuild <paquete>`: vacía (ver docs/frontend/stack.md).
RUN npm ci --ignore-scripts && npm cache clean --force

# Desarrollo: Compose monta el código en /app y un volumen anónimo en /app/node_modules,
# que Docker inicializa con el contenido (y los propietarios) de la imagen.
# Sin HEALTHCHECK: lo define docker-compose.dev.yml (D-31).
FROM deps AS dev
# Vite escribe su caché en node_modules/.vite y la configuración compilada en
# node_modules/.vite-temp: solo esas dos carpetas son del usuario node.
RUN mkdir -p node_modules/.vite node_modules/.vite-temp \
 && chown node:node node_modules/.vite node_modules/.vite-temp
# npm y npx escriben su caché y sus logs en /tmp, el único tmpfs.
ENV npm_config_cache=/tmp/.npm \
    npm_config_update_notifier=false
COPY . .
USER node
EXPOSE 5173
CMD ["node_modules/.bin/vite", "--host", "0.0.0.0", "--port", "5173"]

FROM deps AS build
COPY . .
RUN npm run build

# Producción: nginx sin privilegios (uid 101) en el puerto 8080, solo con dist/ y default.conf.
# nginxinc/nginx-unprivileged:1.30.6-alpine (rama estable, Alpine 3.24.2), por digest.
FROM nginxinc/nginx-unprivileged:1.30.6-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03 AS prod
USER root
RUN rm -rf /usr/share/nginx/html/*
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
# Alpine no trae curl: se usa el wget de BusyBox. `-Y off` ignora http_proxy, porque el wget
# de BusyBox no respeta no_proxy y Docker puede inyectar un proxy (como en el devcontainer).
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=5 \
  CMD ["wget", "-q", "-Y", "off", "-O", "/dev/null", "http://127.0.0.1:8080/"]
