# Armazón de la aplicación

Fase FE-F3. Une el núcleo de [`http-client.md`](http-client.md) con los módulos: providers, router con guards, layouts, tema, toasts y gestión de errores. Los componentes de shadcn y su origen están en [`stack.md`](stack.md#shadcnui-y-estilos).

## Arranque (`src/main.tsx`)

1. `initTheme()` aplica el tema guardado antes de montar React. No hay script inline en `index.html` (D-12, CSP `script-src 'self'`), así que se acepta un parpadeo mínimo.
2. `httpClient.start()` pide el token CSRF (matriz de F2).
3. Crea el `QueryClient` y el router, y monta `AppProviders`.

## Providers (`src/app/providers`)

| Pieza | Función |
|---|---|
| `AppProviders` | `AppErrorBoundary` → `QueryClientProvider` → `AuthProvider` (dependencias del módulo `auth`) → `ProjectsProvider` (dependencias del módulo `projects`) → `TasksProvider` (dependencias del módulo `tasks`) → `SessionStatusProvider` → `RouterProvider`, y el `Toaster`. Registra la reacción a «sesión terminada». |
| `registerSessionEndedReaction` | Se conecta al punto de registro de F2 (`httpClient.onSessionEnded`). Cuando el cliente termina la sesión (ya ha puesto `hasSession` a falso y pedido un token CSRF nuevo), vacía la caché de React Query, resetea los stores ligados a la sesión y navega a `/login` con `replace`. El tema no se resetea: es una preferencia del dispositivo. En las rutas públicas (`/login`, `/register`, `/reset-password`, en `app/paths.ts`) no navega: un `hasSession` antiguo que termina en 401 al abrir un enlace con token haría perder el token. La usan logout, cerrar todas las sesiones y la baja (FE-F4). |
| `SessionStatusProvider` / `useSessionStatus` | Estado `loading`, `authenticated` o `anonymous` para los guards. Sale de `useSession` del módulo `auth` ([`auth.md`](auth.md#estado-de-sesión)), a través de su `index.ts`: los guards no conocen el módulo. Con la prop `status`, los tests de rutas lo fijan. |
| `AppErrorBoundary` | Errores fuera del router: muestra un error genérico y un botón para recargar. |

`shared` sigue sin importar de `app`: la reacción se registra desde `app` en el cliente HTTP de `shared`.

## Router (`src/app/router`)

`appRoutes` define la tabla de F3. `createAppRouter()` la monta con `createBrowserRouter`.

| Ruta | Acceso | Módulo |
|---|---|---|
| `/` | — | Redirige a `/projects` |
| `/login`, `/register`, `/reset-password` | Pública (`PublicOnlyRoute`, `AuthLayout`) | `auth` |
| `/account` | Protegida (`ProtectedRoute`, `AppLayout`) | `auth` |
| `/invitations` | Protegida | `projects` |
| `/projects`, `/projects/:projectId`, `/projects/:projectId/settings` | Protegida | `projects` |
| `/projects/:projectId/tasks`, con `:taskId` anidada (panel lateral `Sheet`) | Protegida | `tasks` |
| `*` | — | 404 |

- **Guards.** `ProtectedRoute` muestra un loader mientras la sesión está en `loading`, y sin sesión redirige a `/login` con `state.from`. `PublicOnlyRoute`, con sesión, redirige con `replace` a ese `state.from` (solo si es una ruta interna: empieza por `/` y no por `//` ni `/\`) o a `/projects`; la redirección quita también el fragmento de un enlace con token.
- **Carga diferida (D-35).** Cada página es un `React.lazy` sobre el barril `modules/<ctx>/ui/pages/<ctx>Pages.ts`, que solo importa el router: cada módulo genera un chunk propio (`authPages-*.js`, `projectsPages-*.js`, `tasksPages-*.js`). `modules/<ctx>/index.ts` no exporta páginas. Sin `export default`: el `lazy` envuelve el export con nombre.
- **Páginas provisionales.** Un título y un aviso hasta que llegue la fase de cada módulo (FE-F5 a FE-F7). Las de `auth` son reales desde FE-F4.
- **Logout.** `AppLayout` tiene el botón «Cerrar sesión» junto al selector de tema (`useLogout` del módulo `auth`).

## Página de componentes (`/dev/ui`, solo en desarrollo)

`src/app/dev/ComponentShowcasePage.tsx` reúne los componentes de shadcn (todas las variantes de botón y badge, formulario, `Select`, `Dialog`, `Sheet`, `AlertDialog`, `DropdownMenu`, tabla, card, skeleton y toasts) y los genéricos, con el selector de tema. Sirve para la comprobación visual en los dos temas con `make up`, en `http://localhost:5173/dev/ui`, sin sesión.

El router solo registra la ruta si `import.meta.env.DEV`. En el build de producción la ruta y su chunk desaparecen: lo comprueba `test/build/cspStyles.test.ts`, y en producción `/dev/ui` muestra la 404. Tailwind sí genera en el CSS las pocas clases que solo usa esta página (unos 0,8 kB).

## Layouts (`src/app/layouts`)

- `AppLayout`: cabecera con el nombre, navegación (Proyectos, Invitaciones y Cuenta), selector de tema y contenido en `Suspense`. Junto a «Invitaciones», el número de invitaciones pendientes (F6): `usePendingInvitationsCount` de `modules/projects/index.ts`; ver [`projects.md`](projects.md).
- `AuthLayout`: columna centrada, con selector de tema.

## Tema (`src/shared/ui/theme`)

- `themeStore` (Zustand con `persist`, clave `taskmk:theme`) guarda solo `light`, `dark` o `system`. Un valor guardado no válido se ignora.
- `initTheme()` pone o quita la clase `dark` en `<html>`, y la actualiza cuando cambia la preferencia y, con `system`, cuando cambia `prefers-color-scheme`.
- `ThemeToggle`: menú desplegable con las tres opciones.
- Los toasts (`sonner.tsx`) leen el mismo `themeStore` (sin `next-themes`).

## Errores

| Situación | Qué se ve |
|---|---|
| Error al renderizar una ruta | `RouteErrorBoundary`, dentro del layout: `ErrorState` con el mensaje del `AppError` y su `requestId`. Si el error no es `AppError`, no se muestra su mensaje: puede llevar detalles internos. |
| Ruta desconocida | `NotFoundPage`. |
| Fallo al cargar un chunk tras un despliegue (D-29) | `ChunkErrorView`, que ofrece recargar. Se reconoce por el mensaje del navegador (Chromium, Firefox, Safari) o de Vite (`Unable to preload CSS`). Nunca recarga sola, así que no entra en bucle. |
| Error fuera del router | `AppErrorBoundary`. |

## Componentes genéricos (`src/shared/ui`)

`EmptyState`, `ErrorState` (con `requestId`), `LoadingState` (esqueletos con `role="status"`), `Pagination` (la página la guarda quien la usa, en la URL; D-02) y `PageHeader`.

## CSP de estilos: sin `<style>` en tiempo de ejecución (D-28, V-01)

**Decidido el 2026-12-13: opciones B + C.** La CSP de Caddy (`style-src 'self'`) no cambia y no lleva `'unsafe-inline'`. Las propiedades `style` de React y el CSSOM no están afectados por la CSP. Sí lo están los elementos `<style>` creados en tiempo de ejecución.

### Análisis del `dist/` (antes de los ajustes)

| Origen | Cuándo | Contenido |
|---|---|---|
| `sonner` 2.0.8 (`__insertCSS`) | Al cargar el módulo, en el chunk principal: en todas las páginas | Fijo para la versión (`sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY=`) |
| `react-style-singleton` 2.2.3, vía `react-remove-scroll-bar` 2.3.8 y `react-remove-scroll` 2.7.2 | Al abrir un componente modal de Radix: `Dialog`, `Sheet`, `AlertDialog`, `Select` y `DropdownMenu` (incluido el selector de tema) | Variable: ancho de la barra de desplazamiento y márgenes del `body`, en px. No se puede fijar con un hash |
| `react-dom` 19 (recursos `<style href precedence>`) | Solo si un componente renderiza `<style>` con `href` y `precedence` | Ninguno lo hace |

Con la CSP actual, los dos primeros producían violaciones en consola (REQ-C06) y dejaban sin estilos los toasts y sin bloqueo de scroll los modales.

### Ajustes aplicados

- **B, `sonner`:** el plugin `build-plugins/cspStyles.ts` quita la llamada a `__insertCSS` de `sonner/dist/index.mjs` e importa `sonner/dist/styles.css`, el CSS que publica la propia librería (equivalente al inyectado). El CSS acaba en el fichero CSS del bundle. Si la llamada no aparece exactamente una vez, o si `sonner` no pasa por el plugin, el build falla. `sonner` se excluye del pre-bundle de desarrollo (`optimizeDeps.exclude`) para que el plugin también actúe con `vite dev`.
- **C, Radix:** `vite.config.ts` sustituye `react-remove-scroll-bar` por `src/shared/ui/scroll-lock/RemoveScrollBar.tsx`. Tiene la misma API y las mismas declaraciones, pero las aplica como estilos en línea del `<body>` con CSSOM y las restaura al quitar el último bloqueo. Las reglas de clase del original están en `removeScrollBar.css`, que usa la variable `--removed-body-scroll-bar-size`. Del paquete original solo se usan sus constantes.
- **Lo que queda en el bundle:** `react-style-singleton` sigue presente porque `react-remove-scroll` lo usa con la opción `inert`, que Radix no pasa, así que nunca se ejecuta. El `<style>` de `react-dom` tampoco se usa.

Tests:

- `src/shared/ui/scroll-lock/RemoveScrollBar.test.tsx`: abrir `Dialog` o `Sheet` bloquea el scroll sin crear `<style>`, y `sonner` no inserta su CSS. Vitest procesa `sonner`, Radix y `react-remove-scroll` con su entrada ESM para aplicar el plugin y el alias.
- `test/build/cspStyles.test.ts`: el plugin funciona con la versión instalada y en el build de producción el CSS de `sonner` y del bloqueo de scroll va en el CSS del bundle, no en el JS, y se usa el sustituto.

Al actualizar `sonner`, `radix-ui` o `react-remove-scroll`, estos tests avisan si el ajuste deja de aplicarse. Si cambia la API de `react-remove-scroll-bar`, hay que revisar el sustituto.

Alternativas descartadas: hash en el `Caddyfile` (solo sirve para `sonner` y obliga a tocar infraestructura en cada versión), `modal={false}` (cambia el comportamiento y no cubre todos los componentes), nonce por petición (el cambio más grande) y `'unsafe-inline'` en `style-src`.
