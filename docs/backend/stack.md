# Stack del backend

Paquete `backend/`: API REST en Express 5 y TypeScript, sobre Node.js 26 (`node:26-alpine`, ver [`docs/infrastructure/stack.md`](../infrastructure/stack.md)).

## Dependencias (SEC-009)

Lista aprobada el 2026-11-09 (plan-backend §3.4, D-37). Versiones aprobadas el 2026-12-06. Fuera de esta lista no entra ninguna dependencia sin aprobación humana. Quedan prohibidas en particular `cors`, `mongoose`, `dotenv`, los contenedores de DI y las librerías de planificación. ESLint rechaza importar `cors`, `mongoose` y `dotenv`.

Reglas:

- Versión exacta, sin `^` ni `~`: `.npmrc` fija `save-exact=true`.
- Ninguna versión con menos de 7 días al añadirla. El lockfile se genera con `npm install --before=<fecha − 7 días>`, de modo que tampoco las transitivas los tienen. El de esta versión usa `--before=2026-11-29`.
- Todo `resolved` del lockfile apunta a `https://registry.npmjs.org/`.

### Producción

| Paquete | Versión | Publicada | Necesidad | Repositorio | En npm desde | Mantenedores | Licencia |
|---|---|---|---|---|---|---|---|
| `express` | 5.3.0 | 2026-10-09 | Servidor HTTP | expressjs/express | 2010 | 5 | MIT |
| `mongodb` | 7.9.1 | 2026-11-19 | Driver nativo de MongoDB, sin ORM | mongodb/node-mongodb-native | 2011 | 2 | Apache-2.0 |
| `zod` | 4.6.7 | 2026-10-12 | Validación del entorno y de la entrada | colinhacks/zod | 2020 | 1 | MIT |
| `jose` | 6.2.18 | 2026-11-18 | JWT HS256 del access token | panva/jose | 2014 | 1 | MIT |
| `cookie-parser` | 1.4.7 | 2024-10-08 | Lectura de cookies | expressjs/cookie-parser | 2014 | 3 | MIT |
| `argon2` | 0.45.2 | 2026-11-03 | Hash de contraseñas | ranisalt/node-argon2 | 2015 | 1 | MIT |
| `helmet` | 8.3.0 | 2026-07-12 | Cabeceras de seguridad y CSP | helmetjs/helmet | 2012 | 2 | MIT |
| `express-rate-limit` | 8.7.5 | 2026-11-18 | Límites de tasa | express-rate-limit/express-rate-limit | 2014 | 2 | MIT |
| `pino` | 10.4.0 | 2026-10-02 | Logger JSON y eventos de seguridad | pinojs/pino | 2016 | 4 | MIT |
| `pino-http` | 11.0.0 | 2025-10-04 | Log de peticiones con redacción | pinojs/pino-http | 2016 | 4 | MIT |

### Desarrollo

| Paquete | Versión | Publicada | Necesidad | Repositorio | En npm desde | Mantenedores | Licencia |
|---|---|---|---|---|---|---|---|
| `typescript` | 6.0.3 | 2026-04-16 | Compilador (`strict`) | microsoft/TypeScript | 2012 | 7 | Apache-2.0 |
| `tsx` | 4.23.15 | 2026-09-20 | Ejecución en desarrollo (`dev`, CLI) | privatenumber/tsx | 2015 | 1 | MIT |
| `vitest` | 5.1.2 | 2026-11-25 | Tests | vitest-dev/vitest | 2021 | 5 | MIT |
| `@vitest/coverage-v8` | 5.1.2 | 2026-11-25 | Cobertura | vitest-dev/vitest | 2023 | 5 | MIT |
| `supertest` | 7.3.2 | 2026-11-07 | Tests de API | ladjs/supertest | 2012 | 6 | MIT |
| `mongodb-memory-server` | 11.4.0 | 2026-11-21 | `mongod` temporal para tests | typegoose/mongodb-memory-server | 2017 | 2 | MIT |
| `eslint` | 10.16.0 | 2026-11-27 | Lint | eslint/eslint | 2013 | 2 | MIT |
| `eslint-plugin-boundaries` | 7.4.5 | 2026-11-25 | Reglas de dependencia entre capas | javierbrea/eslint-plugin-boundaries | 2020 | 1 | MIT |
| `typescript-eslint` | 8.74.0 | 2026-11-23 | Parser y reglas de TypeScript | typescript-eslint/typescript-eslint | 2019 | 2 | MIT |
| `prettier` | 3.10.1 | 2026-11-12 | Formato | prettier/prettier | 2017 | 11 | MIT |
| `pino-pretty` | 13.2.0 | 2026-10-04 | Logs legibles en desarrollo | pinojs/pino-pretty | 2018 | 2 | MIT |
| `@types/node` | 26.6.11 | 2026-11-26 | Tipos de Node 26 | DefinitelyTyped | 2016 | 1 | MIT |
| `@types/express` | 5.0.6 | 2025-12-01 | Tipos de Express 5 | DefinitelyTyped | 2016 | 1 | MIT |
| `@types/cookie-parser` | 1.4.10 | 2025-10-24 | Tipos | DefinitelyTyped | 2016 | 1 | MIT |
| `@types/supertest` | 7.2.1 | 2026-07-14 | Tipos | DefinitelyTyped | 2016 | 1 | MIT |

Decisiones del 2026-12-06:

- **TypeScript 6.0.3, no 7.x.** `typescript-eslint` 8.74.0 admite `typescript >=4.8.4 <6.1.0`. Se sube cuando `typescript-eslint` admita TypeScript 7.
- **`vite` como transitiva.** `vitest` 5 lo declara como *peer* obligatorio. npm lo instala solo y el lockfile lo fija (8.4.0). No se declara en `package.json`.
- **Sin `@eslint/js`.** No está en la lista aprobada. Bastan las configuraciones de `typescript-eslint` y las reglas explícitas de `eslint.config.js`.

### Avisos conocidos de `npm audit`

Ninguno: `npm audit` no encuentra vulnerabilidades (2026-12-08). El aviso de `minimatch` 11.0.9 ([GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w), solo desarrollo) se cerró al actualizar a 11.0.10 con Dependabot (#12).

## Instalación: `--ignore-scripts` y lista explícita (D-11)

La instalación es siempre `npm ci --ignore-scripts` (plan-backend D-11, plan-infrastructure C-03), seguida de `npm rebuild <paquete>` para cada paquete de la lista explícita.

**Lista explícita: vacía.** Ningún paquete necesita su script de instalación. Resultado de la comprobación de BE-F0 (2026-12-06), que cierra plan-infrastructure V-03 y B11:

| Paquete con script | Script | Sin el script | Comprobado en |
|---|---|---|---|
| `argon2` 0.45.2 | `install`: `node-gyp-build` | Funciona: el paquete trae binarios precompilados (`prebuilds/`) para `linux-x64` y `linux-arm64`, en glibc y en musl, y `node-gyp-build` los carga al importar. No compila nada ni necesita toolchain | Devcontainer (Debian 13, glibc) y imagen `node:26-alpine` (musl): `hash` y `verify` correctos |
| `mongodb-memory-server` 11.4.0 | `postinstall`: descarga `mongod` | Funciona: si el binario no está en caché, lo descarga en el primer arranque | Devcontainer: descarga `mongod` 8.0.38 (`debian12`, x86_64) desde `fastdl.mongodb.org` |
| `esbuild` 0.28.2 (transitiva de `tsx` y `vite`) | `postinstall`: verifica el binario | Funciona: npm instala el binario de la plataforma como dependencia opcional (`@esbuild/linux-x64`, `@esbuild/linux-arm64`) | Devcontainer e imagen `dev` (`tsx watch`) |
| `fsevents` (transitiva) | — | Solo macOS; no se instala en Linux | — |

Si una dependencia nueva necesitara su script, se añade a esta tabla y al `Dockerfile` (`npm rebuild <paquete>` tras `npm ci --ignore-scripts`), con aprobación humana.

### Binario de `mongod` para los tests

- Versión fijada en `package.json` (`config.mongodbMemoryServer.version`): **8.0.38**, la misma que `mongo` en [`docs/infrastructure/stack.md`](../infrastructure/stack.md). Si infraestructura cambia la versión de `mongo`, se cambia aquí a la vez.
- En el devcontainer (Debian 13, x86_64) `mongodb-memory-server` elige el build `debian12`, porque MongoDB 8.0.38 no publica build para Debian 13. No hace falta `MONGOMS_DISTRO`.
- Se descarga desde `fastdl.mongodb.org`, que ya está en la lista de salida, y se guarda en `~/.cache/mongodb-binaries`.
- Los tests no se ejecutan en Alpine: el binario es de glibc (plan-infrastructure C-01).

## Alias `#src/*` (D-02)

| Herramienta | Mecanismo | Resuelve a |
|---|---|---|
| Node en ejecución (`node dist/main.js`) | `imports` de `package.json` | `./dist/*` |
| `tsc` y `tsx` (`dev`, CLI de desarrollo) | `compilerOptions.paths` de `tsconfig.json` | `./src/*` |
| Vitest | `resolve.alias` de `vitest.config.ts` | `./src/*.ts` |
| ESLint (`eslint-plugin-boundaries`) | Resolver local `eslint/import-resolver.cjs` | `./src/*.ts` |

Los imports se escriben con extensión `.js` (`#src/shared/domain/DomainError.js`), como exige `module: nodenext`. La imagen `prod` incluye `package.json` porque Node necesita su campo `imports`.

## Reglas de dependencia (plan-backend §3.3)

`eslint.config.js` las aplica con `eslint-plugin-boundaries` y `npm run lint` las comprueba:

- `domain` y `shared/domain` solo importan `domain` de su módulo y `shared/domain`. Ningún paquete ni módulo de Node.
- `application` y `shared/application` importan `domain` y `application` de su módulo y de `shared`. Ningún paquete ni módulo de Node.
- `infrastructure` importa su módulo y `shared`.
- `shared/infrastructure` no importa módulos.
- Un módulo no importa el interior de otro. `app.ts`, `main.ts` y `src/cli/` solo acceden a los módulos por su `index.ts`.
- Los `*.test.ts` pueden importar paquetes (Vitest, Supertest), el arnés de `test/` y, en `application`, la `infrastructure` de su módulo (los `InMemory*Repository`).
- Barrera contra BOLA de `tasks` (§3.6): solo `TaskAccessGuard`, su test, los adaptadores de persistencia de `tasks` y `tasks/index.ts` pueden importar el puerto interno de lectura sin actor (`no-restricted-imports`, ver [`tasks.md`](tasks.md#barrera-contra-bola-36)).
- Prohibidos `console`, `export default`, `eval` y `new Function`. `export default` solo se admite en `eslint.config.js` y `vitest.config.ts`, porque esas herramientas lo exigen.

`test/lint/boundaries.test.ts` comprueba estas reglas con código de ejemplo. Por ejemplo, un import de `mongodb` desde `domain` falla.

## Imagen Docker

`backend/Dockerfile`, con contexto `backend/`. Base `node:26-alpine` por digest, la misma que la imagen `migrate`.

| Etapa | Contenido |
|---|---|
| `deps` | `npm ci --ignore-scripts` con todas las dependencias, en una capa separada del código |
| `dev` | `deps` + código. `CMD`: `tsx watch src/main.ts`. Usuario `node` |
| `build` | `deps` + código. `tsc -p tsconfig.build.json` y `npm prune --omit=dev --ignore-scripts` |
| `prod` | Solo `dist/`, `data/` (lista de contraseñas comunes, ver [`authentication.md`](authentication.md#lista-de-contraseñas-comunes)), `package.json` y dependencias de producción. Usuario `node`. `HEALTHCHECK` con el `fetch` de Node contra `http://127.0.0.1:3000/health`. `CMD ["node", "dist/main.js"]` |

Compatibilidad con las restricciones de Compose (`read_only`, `tmpfs` solo en `/tmp`, `cap_drop: [ALL]`, `no-new-privileges`), comprobada en BE-F0:

- `prod` corre como `node` y solo escribe en stdout y stderr. El CLI (`node dist/cli/index.js`) tampoco escribe en disco.
- `dev`, con el código montado en `/app` y un volumen anónimo en `/app/node_modules`, como en `docker-compose.dev.yml`:
  - `tsx watch` arranca y reinicia al cambiar un fichero;
  - `tsx` guarda su caché de compilación en `/tmp`;
  - `npx tsx …` (CLI en desarrollo, plan-infrastructure S-09) funciona porque la imagen fija `npm_config_cache=/tmp/.npm` y desactiva el aviso de actualización de npm (`npm_config_update_notifier=false`).
- La imagen no fija `NODE_ENV`: lo fija `environment:` de cada override de Compose (S-03), y el backend lo exige sin valor por defecto.

## Scripts

| Script | Comando |
|---|---|
| `dev` | `tsx watch src/main.ts` |
| `build` | `tsc -p tsconfig.build.json` |
| `start` | `node dist/main.js` |
| `lint` | `eslint .` |
| `format` | `prettier --write .` |
| `typecheck` | `tsc --noEmit` |
| `test` | `vitest run` |
| `test:watch` | `vitest` |
| `admin` | `node dist/cli/index.js` |
| `admin:dev` | `tsx src/cli/index.ts` |

`make check` (infraestructura, fase 6) ejecutará `lint`, `typecheck` y `test` en el devcontainer, nunca en Alpine.
