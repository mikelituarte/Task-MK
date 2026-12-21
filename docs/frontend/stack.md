# Stack del frontend

Paquete `frontend/`: SPA en React 19 y TypeScript, construida con Vite 8, sobre Node.js 26 en desarrollo (`node:26-alpine`, ver [`docs/infrastructure/stack.md`](../infrastructure/stack.md)).

El núcleo compartido (errores, configuración y cliente HTTP con CSRF y refresh) se describe en [`http-client.md`](http-client.md), el armazón de la aplicación (providers, router, guards, layouts, tema y errores), en [`app-shell.md`](app-shell.md), el módulo `auth` y el arnés de E2E, en [`auth.md`](auth.md), el módulo `projects`, en [`projects.md`](projects.md), y el módulo `tasks`, en [`tasks.md`](tasks.md).

## Dependencias (SEC-009)

Lista aprobada el 2026-11-09 (plan-frontend P6, D-32). Versiones aprobadas el 2026-12-06. Fuera de esta lista no entra ninguna dependencia sin aprobación humana, incluidos los paquetes que añada un componente de shadcn.

Reglas:

- Versión exacta, sin `^` ni `~`: `.npmrc` fija `save-exact=true`.
- Ninguna versión con menos de 7 días al añadirla. El lockfile se genera con `npm install --before=<fecha − 7 días>`, de modo que tampoco las transitivas los tienen. El de esta versión usa `--before=2026-11-29`.
- Todo `resolved` del lockfile apunta a `https://registry.npmjs.org/`. Las únicas entradas sin `resolved` son dependencias empaquetadas (`inBundle`) dentro de `@tailwindcss/oxide-wasm32-wasi`, que llegan en el tarball de ese paquete, descargado del registro.

### Producción

| Paquete | Versión | Publicada | Necesidad | Repositorio | En npm desde | Mantenedores | Licencia |
|---|---|---|---|---|---|---|---|
| `react` | 19.3.1 | 2026-10-14 | UI | react/react | 2011 | 2 | MIT |
| `react-dom` | 19.3.1 | 2026-10-14 | Render en el DOM | react/react | 2014 | 2 | MIT |
| `react-router-dom` | 7.18.7 | 2026-11-24 | Routing (`RouterProvider`) | remix-run/react-router | 2016 | 2 | MIT |
| `@tanstack/react-query` | 5.108.4 | 2026-11-23 | Estado de servidor | TanStack/query | 2022 | 3 | MIT |
| `zustand` | 5.1.0 | 2026-11-06 | Estado de UI | pmndrs/zustand | 2019 | 3 | MIT |
| `react-hook-form` | 7.92.0 | 2026-11-11 | Formularios | react-hook-form/react-hook-form | 2019 | 1 | MIT |
| `@hookform/resolvers` | 7.0.9 | 2026-11-24 | Zod en los formularios | react-hook-form/resolvers | 2020 | 3 | MIT |
| `zod` | 4.6.7 | 2026-10-12 | Validación (la misma versión que el backend) | colinhacks/zod | 2020 | 1 | MIT |
| `axios` | 1.21.1 | 2026-11-09 | HTTP | axios/axios | 2014 | 1 | MIT |
| `clsx` | 2.1.1 | 2024-04-23 | Utilidad `cn` de shadcn | lukeed/clsx | 2018 | 1 | MIT |
| `tailwind-merge` | 3.7.1 | 2026-11-19 | Utilidad `cn` de shadcn | dcastil/tailwind-merge | 2021 | 1 | MIT |
| `class-variance-authority` | 0.7.1 | 2024-11-26 | Variantes de componentes shadcn | joe-bell/cva | 2022 | 1 | Apache-2.0 |
| `lucide-react` | 1.84.0 | 2026-11-29 | Iconos de shadcn | lucide-icons/lucide | 2020 | 1 | ISC |
| `radix-ui` | 1.8.1 | 2026-10-12 | Primitivas de Radix (paquete único que importan los componentes de shadcn) | radix-ui/primitives | 2022 | 2 | MIT |
| `sonner` | 2.0.8 | 2026-08-09 | Toasts (componente de shadcn) | emilkowalski/sonner | 2023 | 1 | MIT |

### Desarrollo

| Paquete | Versión | Publicada | Necesidad | Repositorio | En npm desde | Mantenedores | Licencia |
|---|---|---|---|---|---|---|---|
| `vite` | 8.4.0 | 2026-11-26 | Build y servidor de desarrollo | vitejs/vite | 2020 | 3 | MIT |
| `@vitejs/plugin-react` | 6.3.0 | 2026-11-09 | Plugin de React para Vite | vitejs/vite-plugin-react | 2021 | 3 | MIT |
| `tailwindcss` | 4.3.5 | 2026-11-06 | CSS | tailwindlabs/tailwindcss | 2017 | 3 | MIT |
| `@tailwindcss/vite` | 4.3.5 | 2026-11-06 | Tailwind 4 en Vite | tailwindlabs/tailwindcss | 2024 | 3 | MIT |
| `tw-animate-css` | 1.4.0 | 2025-09-24 | Animaciones de shadcn con Tailwind 4 | Wombosvideo/tw-animate-css | 2025 | 1 | MIT |
| `typescript` | 6.0.3 | 2026-04-16 | Compilador (`strict`) | microsoft/TypeScript | 2012 | 7 | Apache-2.0 |
| `vitest` | 5.1.2 | 2026-11-25 | Tests | vitest-dev/vitest | 2021 | 5 | MIT |
| `@vitest/coverage-v8` | 5.1.2 | 2026-11-25 | Cobertura | vitest-dev/vitest | 2023 | 5 | MIT |
| `jsdom` | 31.0.1 | 2026-11-13 | Entorno DOM de Vitest | jsdom/jsdom | 2011 | 6 | MIT |
| `@testing-library/react` | 16.3.3 | 2026-08-27 | Tests de componentes | testing-library/react-testing-library | 2019 | 18 | MIT |
| `@testing-library/dom` | 10.4.2 | 2026-09-13 | *Peer* obligatoria de la anterior | testing-library/dom-testing-library | 2019 | 18 | MIT |
| `@testing-library/user-event` | 14.6.13 | 2026-11-18 | Interacción del usuario en tests | testing-library/user-event | 2019 | 18 | MIT |
| `@testing-library/jest-dom` | 8.0.0 | 2026-11-19 | *Matchers* del DOM (exige Vitest 5) | testing-library/jest-dom | 2019 | 18 | MIT |
| `msw` | 3.0.8 | 2026-11-26 | Simulación de la API en tests | mswjs/msw | 2018 | 1 | MIT |
| `@playwright/test` | 1.65.1 | 2026-11-13 | E2E (humo de CSP en F4, resto en F8) | microsoft/playwright | 2020 | 5 | Apache-2.0 |
| `eslint` | 10.16.0 | 2026-11-27 | Lint | eslint/eslint | 2013 | 2 | MIT |
| `eslint-plugin-boundaries` | 7.4.5 | 2026-11-25 | Reglas de dependencia entre capas | javierbrea/eslint-plugin-boundaries | 2020 | 1 | MIT |
| `typescript-eslint` | 8.74.0 | 2026-11-23 | Parser y reglas de TypeScript | typescript-eslint/typescript-eslint | 2019 | 2 | MIT |
| `eslint-plugin-react-hooks` | 7.1.1 | 2026-04-17 | Reglas de hooks | facebook/react | 2018 | 1 | MIT |
| `prettier` | 3.10.1 | 2026-11-12 | Formato | prettier/prettier | 2017 | 11 | MIT |
| `@types/react` | 19.3.3 | 2026-11-25 | Tipos | DefinitelyTyped | 2016 | 1 | MIT |
| `@types/react-dom` | 19.3.0 | 2026-09-09 | Tipos | DefinitelyTyped | 2016 | 1 | MIT |
| `@types/node` | 26.6.11 | 2026-11-26 | Tipos de `vite.config.ts` (la misma versión que el backend) | DefinitelyTyped | 2016 | 1 | MIT |

Decisiones del 2026-12-06:

- **TypeScript 6.0.3, no 7.x.** `typescript-eslint` 8.74.0 admite `typescript >=4.8.4 <6.1.0`. Igual que en el backend.
- **`react-router-dom` 7.18.7.** Es el paquete nombrado en el plan y sigue recibiendo parches. React Router 8 solo se publica como `react-router`, que sería una dependencia nueva.
- **Sin `next-themes`.** El componente `sonner` de shadcn lo importa para leer el tema. En F3 se adaptó ese único fichero para que use el `themeStore` propio, en vez de añadir una segunda fuente de verdad del tema (ver «shadcn/ui y estilos»).
- **Sin `eslint-plugin-react`.** Solo es compatible con ESLint hasta la 9.7. Las reglas de seguridad de JSX se escriben con `no-restricted-syntax`.
- **Sin la CLI de `shadcn` como dependencia.** `components.json` se escribe a mano. `npx shadcn add` descargaría la CLI sin versión fija y pediría el registro a `ui.shadcn.com`, que no está en la lista de salida del devcontainer. Decisión de F3 (2026-12-13): los componentes se copian a mano del repositorio oficial en GitHub, fijados a un commit (ver «shadcn/ui y estilos»).

### Avisos conocidos de `npm audit`

Ninguno: `npm audit` no encuentra vulnerabilidades (2026-12-08). El aviso de `minimatch` 11.0.9 ([GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w), solo desarrollo) se cerró al actualizar a 11.0.10 con Dependabot (#16).

## Instalación: `--ignore-scripts` y lista explícita (D-03)

`.npmrc` fija `ignore-scripts=true`, de modo que `npm install` y `npm ci` nunca ejecutan scripts de instalación, también en CI. La instalación de referencia es `npm ci --ignore-scripts`.

**Lista explícita: vacía.** Ningún paquete necesita su script de instalación. Comprobado en F0 (2026-12-06): el único paquete del lockfile con script es `fsevents`, que solo se instala en macOS. Los binarios nativos de la toolchain (`rolldown`, `@tailwindcss/oxide`, `lightningcss`) llegan como dependencias opcionales por plataforma, sin scripts. El lockfile incluye las variantes `linux-x64` y `linux-arm64`, en glibc y en musl (Alpine).

Si una dependencia nueva necesitara su script, se añade a esta sección y al `Dockerfile` (`npm rebuild <paquete>` tras `npm ci --ignore-scripts`), con aprobación humana.

## TypeScript y alias `@/`

- `strict: true`, más `noUncheckedIndexedAccess`, `verbatimModuleSyntax` y `noUnused*`. `any` explícito prohibido por ESLint.
- Un solo `tsconfig.json` para `src/`, `test/` y los ficheros de configuración. `typecheck` y `build` ejecutan `tsc --noEmit`.

| Herramienta | Mecanismo para `@/` |
|---|---|
| `tsc` | `compilerOptions.paths` |
| Vite y Vitest | `resolve.alias` de `vite.config.ts` (Vitest la hereda con `mergeConfig`) |
| ESLint (`eslint-plugin-boundaries`) | Resolver local `eslint/import-resolver.cjs` |

## Vite: servidor de desarrollo y proxy (plan-frontend §7.5)

- `host: 0.0.0.0`, puerto 5173 con `strictPort`.
- `/api` se reenvía a `API_PROXY_TARGET`, por defecto `http://backend:3000` (D-30). La variable solo la lee Node al cargar `vite.config.ts`: no es `VITE_*` y no llega al navegador. El MVP no define ninguna variable `VITE_*`.
- `xfwd: true` añade `X-Forwarded-For`, para que `TRUST_PROXY=1` del backend tenga sentido. Sin `changeOrigin`: el backend recibe el `Host` del cliente (D-29).
- Comprobado con Vite 8.4.0 y un servidor de eco: una petición con `X-Forwarded-For: 203.0.113.7` llega como `203.0.113.7,127.0.0.1`, con `Host` y ruta intactos. Vite añade también `X-Forwarded-Host`, `-Port` y `-Proto`.
- Vite escribe su caché en `node_modules/.vite` y `node_modules/.vite-temp` (configuración compilada).
- CSP de estilos (D-28): el plugin `build-plugins/cspStyles.ts` y el alias de `react-remove-scroll-bar` evitan que las dependencias creen `<style>` en tiempo de ejecución. Ver [`app-shell.md`](app-shell.md#csp-de-estilos-sin-style-en-tiempo-de-ejecución-d-28-v-01).
- CSP de scripts (REQ-C06): zod 4 prueba `new Function("")` al crear el primer `z.object`, y la CSP sin `'unsafe-eval'` lo reporta como violación de `script-src` aunque zod capture el error. `src/shared/config/zodConfig.ts` activa `z.config({ jitless: true })` y `main.tsx` lo importa en primer lugar, antes de que se cree ningún esquema. Lo detectó el humo de CSP de FE-F4.

## Vitest

Entorno `jsdom`, `vitest.setup.ts` carga los *matchers* de `@testing-library/jest-dom`. MSW 3 intercepta las peticiones de Axios en los tests (`server.listen({ onUnhandledFrame: 'error' })`; en MSW 3 la opción ya no se llama `onUnhandledRequest`). jsdom no tiene `navigator.locks`: se usa un doble. Tests junto al código (`src/**/*.test.{ts,tsx}`) y, fuera de `src`, `test/**/*.test.ts` (ESLint, `index.html` y build, en entorno `node`). `sonner`, Radix y `react-remove-scroll` se procesan con Vite y su entrada ESM (`server.deps.inline`, `resolve.mainFields`) para que los tests usen los mismos ajustes de CSP que el build.

## ESLint

`eslint.config.js`. `npm run lint` falla ante cualquier error. `test/lint/rules.test.ts` comprueba las reglas con código de ejemplo.

### Reglas de dependencia (plan-frontend §3.4)

Con `eslint-plugin-boundaries`. Cada carpeta de `src` es un elemento; cualquier fichero fuera de ellos es un error.

| Desde | Puede importar |
|---|---|
| `modules/*/domain` | `domain` de su módulo y `shared/domain`. Ningún paquete |
| `modules/*/application` | `domain` y `application` de su módulo; `shared/domain`, `shared/infrastructure/query`, `shared/lib`; el `index.ts` de otros módulos |
| `modules/*/infrastructure` | Su módulo (`domain`, `application`, `infrastructure`); `shared` salvo `ui` y `hooks` |
| `modules/*/ui` (y `ui/pages`) | `domain`, `application` y `ui` de su módulo; `shared/domain`, `ui`, `hooks` y `lib`; el `index.ts` de otros módulos |
| `modules/*/index.ts` | Su módulo y `shared` |
| `shared/domain` | Solo `shared/domain`. Ningún paquete |
| Resto de `shared` | Solo `shared`. Nunca `modules` |
| `app` | `shared`, `app` y el `index.ts` de los módulos. Solo `app/router` importa `modules/*/ui/pages` (D-35) |
| `main.tsx` | `app` y `shared` |
| `*.test.ts(x)` | Además, paquetes y la `infrastructure` de su módulo (mocks de MSW) |

Axios solo se importa en `modules/*/infrastructure` y `shared/infrastructure/http` (`no-restricted-imports`).

### Seguridad y calidad

En todo `src`. Prohibido desactivarlas con `eslint-disable` (plan-frontend §3.7).

- `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` y URL `javascript:`.
- `document.cookie` (y cualquier propiedad `cookie`).
- `localStorage` y `sessionStorage` directos, también como `window.*`, `globalThis.*` o `self.*`: solo a través de `persist` de Zustand.
- `process` en el código del navegador.
- `any` explícito, `console`, `eval`, `new Function` y `export default` (salvo en los `*.config.*`, que lo exigen).
- Directivas `eslint-disable` sin uso: aviso.

## shadcn/ui y estilos

- `components.json`: estilo `new-york`, Tailwind 4 con variables CSS, iconos `lucide`, alias a `@/shared/ui`, `@/shared/lib` (`utils` exporta `cn`) y `@/shared/hooks`. `registries` vacío: solo el registro oficial.
- Los ficheros generados en `shared/ui` conservan el nombre y la estructura de shadcn (D-05).
- `index.html` sin scripts ni estilos inline (CSP `script-src 'self'`). Lo comprueba `test/static/indexHtml.test.ts`.
- Fuentes: la pila del sistema de Tailwind (`font-sans`). Ninguna fuente de un CDN: la CSP (`font-src 'self'`) lo impide.

### Origen de los componentes (F3)

Copiados a mano, sin la CLI, del repositorio oficial [`shadcn-ui/ui`](https://github.com/shadcn-ui/ui) (licencia MIT), fijados al commit `503a3a57aec9a3817e37f90aa0817b1fabd284d0` (2026-08-31). Es el último anterior a `c257f688`, que cambia `import { cn } from "@/lib/utils"` por el paquete npm `cn` (no aprobado). Para estos ficheros es la única diferencia entre los dos commits.

| Fichero en `frontend/src/shared/ui/` | Origen en el repositorio |
|---|---|
| `alert-dialog.tsx`, `badge.tsx`, `button.tsx`, `card.tsx`, `dialog.tsx`, `dropdown-menu.tsx`, `input.tsx`, `label.tsx`, `select.tsx`, `sheet.tsx`, `skeleton.tsx`, `sonner.tsx`, `table.tsx`, `textarea.tsx` | `apps/v4/registry/new-york-v4/ui/<nombre>.tsx` |
| Variables de color de `src/index.css` (`@theme inline`, `:root`, `.dark`, `@layer base`) | `apps/v4/public/r/colors/neutral.json` (`cssVarsV4`), con el formato que escribe la CLI para Tailwind 4 |

Se descargan con `gh api "repos/shadcn-ui/ui/contents/<ruta>?ref=<commit>" -H "Accept: application/vnd.github.raw"` (`api.github.com` está en la lista de salida). Se aplican las mismas transformaciones que haría la CLI con `components.json`:

- `@/lib/utils` → `@/shared/lib/utils` y `@/registry/new-york-v4/ui/button` → `@/shared/ui/button`;
- sin la directiva `"use client"` (`rsc: false`).

Única variante (D-05), en `sonner.tsx`: el tema sale de `useThemeStore` en vez de `useTheme` de `next-themes`, y sobra la aserción de tipo `theme as ToasterProps["theme"]` (el tipo del store ya coincide; `typescript-eslint` la marca como innecesaria). Las dependencias que piden (`radix-ui`, `lucide-react`, `class-variance-authority`, `sonner`) ya estaban aprobadas.

Los catorce ficheros están en `.prettierignore` para que sigan idénticos al origen y se puedan comparar con él. Para actualizarlos, se elige un commit nuevo, se vuelven a descargar y se revisa el diff completo antes de aplicarlo.

## Scripts (plan-frontend §7.8)

| Script | Comando |
|---|---|
| `dev` | `vite` |
| `build` | `tsc --noEmit && vite build` |
| `preview` | `vite preview` |
| `lint` | `eslint .` |
| `format` | `prettier --write .` |
| `typecheck` | `tsc --noEmit` |
| `test` | `vitest run` |
| `test:watch` | `vitest` |
| `test:e2e` | `playwright test` (specs en `e2e/`: `smoke-csp` desde F4 y el resto en F8; usa el Chromium de `E2E_CHROMIUM_PATH` si está definida, ver [`auth.md`](auth.md#e2e-humo-de-csp-frontende2e)) |

## Imagen Docker (plan-frontend F1)

`frontend/Dockerfile`, con contexto `frontend/`. Bases por digest, registradas en [`docs/infrastructure/stack.md`](../infrastructure/stack.md): `node:26-alpine` (la misma que el backend) y `nginxinc/nginx-unprivileged:1.30.6-alpine` (rama estable de nginx, aprobada el 2026-12-06).

| Etapa | Contenido |
|---|---|
| `deps` | `npm ci --ignore-scripts` con todas las dependencias, en una capa separada del código |
| `dev` | `deps` + código. `CMD`: `vite --host 0.0.0.0 --port 5173`. Usuario `node`. Sin `HEALTHCHECK`: lo define `docker-compose.dev.yml` (D-31) |
| `build` | `deps` + código. `npm run build` (`tsc --noEmit && vite build`), salida en `dist/` |
| `prod` | nginx sin privilegios (uid 101) en el puerto 8080, con `dist/` y `nginx/default.conf`. `HEALTHCHECK` con `wget` de BusyBox contra `http://127.0.0.1:8080/` |

`.dockerignore` excluye `node_modules`, `dist`, `coverage`, `.git`, `e2e`, `playwright-report`, `test-results` y cualquier fichero de entorno.

Compatibilidad con las restricciones de Compose (`read_only`, `cap_drop: [ALL]`, `no-new-privileges`), comprobada en F1:

- `prod`, con `tmpfs` en `/tmp` (pid) y `/var/cache/nginx` (temporales), corre como uid 101 y queda `healthy`.
- `dev`, con `tmpfs` solo en `/tmp`, el código montado en `/app` y un volumen anónimo en `/app/node_modules`, como en `docker-compose.dev.yml`:
  - Vite arranca, responde en 5173, pasa el health check de Compose y recarga al cambiar un fichero;
  - Vite solo escribe en `node_modules/.vite` (caché) y `node_modules/.vite-temp` (configuración compilada). La imagen crea esas dos carpetas con propietario `node`; el volumen anónimo las hereda. El resto de `node_modules` es de `root` y de solo lectura para `node`;
  - npm y npx escriben su caché en `/tmp` (`npm_config_cache=/tmp/.npm`).
- El `HEALTHCHECK` usa `wget -Y off`: el `wget` de BusyBox respeta `http_proxy` pero no `no_proxy`, y Docker inyecta un proxy en los contenedores cuando lo define `~/.docker/config.json` (como en el devcontainer). Sin `-Y off`, la sonda salía por el proxy y el contenedor quedaba `unhealthy`.

## nginx (`frontend/nginx/default.conf`)

| Ruta | Comportamiento |
|---|---|
| `/api/` (con barra) | Proxy a `backend:3000` sin reescribir la ruta. `limit_req` 30 r/s por cliente (clave `$http_x_forwarded_for`), ráfaga de 60 sin retardo (`nodelay`), 429 al superarla. `Host` del cliente, `X-Forwarded-For` ampliado (`$proxy_add_x_forwarded_for`), `X-Forwarded-Proto` intacto (`$http_x_forwarded_proto`). `proxy_read_timeout 30s` |
| `/assets/…` | Estático, `Cache-Control: public, max-age=31536000, immutable`. 404 real si el fichero no existe (D-29) |
| `/` y `/index.html` | `index.html` con `Cache-Control: no-cache` |
| Resto (`/login`, `/health`, `/api` sin barra…) | Fallback SPA (`try_files $uri /index.html`). `/health` nunca llega al backend. `/api` sin barra redirige a `/api/` |

- `server_tokens off`, `client_max_body_size 128k` (413 por encima).
- `absolute_redirect off`: las redirecciones de nginx son relativas. Sin ello llevarían el esquema y el puerto internos (`http://…:8080`), que no existen detrás de Caddy.
- `resolver 127.0.0.11 valid=10s` y `proxy_pass` a una variable: nginx vuelve a resolver `backend` cuando se recrea (D-29, plan-infrastructure R-01). Tras recrear `backend` con otra IP, la API vuelve a responder en menos de 10 s sin reiniciar nginx.
- Ninguna cabecera de seguridad: las aplica Caddy. Un `add_header` dentro de un `location` anula los heredados, así que solo se añade `Cache-Control`.
- El 429 de `limit_req` y el 413 llevan el cuerpo HTML de nginx (sin versión), no JSON (D-29).
