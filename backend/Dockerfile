# Imagen del backend de Task-MK (plan-backend §8.10). Contexto: backend/.
# Etapas: deps → dev (desarrollo) y deps → build → prod (producción).
# Funciona con read_only, tmpfs en /tmp, cap_drop: [ALL] y no-new-privileges.

# node:26-alpine (Node 26.13.1), la misma base y digest que docs/infrastructure/stack.md.
FROM node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# --ignore-scripts siempre (D-11). Lista explícita de paquetes cuyos scripts se ejecutan
# después con `npm rebuild <paquete>`: vacía (ver docs/backend/stack.md).
RUN npm ci --ignore-scripts && npm cache clean --force

# Desarrollo: Compose monta el código en /app y un volumen anónimo en /app/node_modules,
# que Docker inicializa con el contenido de la imagen.
FROM deps AS dev
# npm y npx (CLI de desarrollo, S-09) escriben su caché y sus logs en /tmp, el único tmpfs.
ENV npm_config_cache=/tmp/.npm \
    npm_config_update_notifier=false
COPY . .
USER node
EXPOSE 3000
CMD ["node_modules/.bin/tsx", "watch", "src/main.ts"]

FROM deps AS build
COPY . .
RUN node_modules/.bin/tsc -p tsconfig.build.json \
 && npm prune --omit=dev --ignore-scripts \
 && npm cache clean --force

# Producción: solo dist/, data/ (lista de contraseñas comunes, D-36), package.json (lo
# necesitan los imports #src/*, D-02) y dependencias de producción. Ficheros de root, de solo lectura para el usuario node.
FROM node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS prod
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/data ./data
COPY package.json ./
USER node
EXPOSE 3000
# Alpine no trae curl: se usa el fetch de Node.
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/main.js"]
