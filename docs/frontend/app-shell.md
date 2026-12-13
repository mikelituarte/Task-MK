# Armazón de la aplicación

Fase FE-F3. Une el núcleo de [`http-client.md`](http-client.md) con los módulos: providers, router con guards, layouts, tema, toasts y gestión de errores. Los componentes de shadcn y su origen están en [`stack.md`](stack.md#shadcnui-y-estilos).

## Arranque (`src/main.tsx`)

1. `initTheme()` aplica el tema guardado antes de montar React. No hay script inline en `index.html` (D-12, CSP `script-src 'self'`), así que se acepta un parpadeo mínimo.
2. `httpClient.start()` pide el token CSRF (matriz de F2).
3. Crea el `QueryClient` y el router, y monta `AppProviders`.

## Providers (`src/app/providers`)

| Pieza | Función |
|---|---|
| `AppProviders` | `AppErrorBoundary` → `QueryClientProvider` → `SessionStatusProvider` → `RouterProvider`, y el `Toaster`. Registra la reacción a «sesión terminada». |
| `registerSessionEndedReaction` | Se conecta al punto de registro de F2 (`httpClient.onSessionEnded`). Cuando el cliente termina la sesión (ya ha puesto `hasSession` a falso y pedido un token CSRF nuevo), vacía la caché de React Query, resetea los stores ligados a la sesión y navega a `/login` con `replace`. El tema no se resetea: es una preferencia del dispositivo. |
| `SessionStatusProvider` / `useSessionStatus` | Estado `loading`, `authenticated` o `anonymous` para los guards. **Provisional hasta FE-F4:** se deriva de `hasSession`. En FE-F4 lo dará `useSession` del módulo `auth` (`GET /auth/me`), que aporta el estado `loading`. |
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

- **Guards.** `ProtectedRoute` muestra un loader mientras la sesión está en `loading`, y sin sesión redirige a `/login` con `state.from`. `PublicOnlyRoute` redirige a `/projects` con sesión.
- **Carga diferida (D-35).** Cada página es un `React.lazy` sobre el barril `modules/<ctx>/ui/pages/<ctx>Pages.ts`, que solo importa el router: cada módulo genera un chunk propio (`authPages-*.js`, `projectsPages-*.js`, `tasksPages-*.js`). `modules/<ctx>/index.ts` no exporta páginas. Sin `export default`: el `lazy` envuelve el export con nombre.
- **Páginas provisionales.** Un título y un aviso hasta que llegue la fase de cada módulo (FE-F4 a FE-F7).

## Layouts (`src/app/layouts`)

- `AppLayout`: cabecera con el nombre, navegación (Proyectos, Invitaciones y Cuenta), selector de tema y contenido en `Suspense`. El número de invitaciones pendientes es un hueco que rellena F6.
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

## CSP de estilos: inyecciones de `<style>` (D-28, V-01)

**Estado: pendiente de decisión humana.** La CSP de Caddy tiene `style-src 'self'`. Las propiedades `style` de React y el CSSOM no están afectados. Sí lo están los elementos `<style>` que se crean en tiempo de ejecución. Análisis del `dist/` de `npm run build` en F3:

| Origen | Cuándo | Contenido | Efecto con la CSP actual |
|---|---|---|---|
| `sonner` 2.0.8 (`__insertCSS`) | Al cargar el módulo, en el chunk principal: en **todas** las páginas | Fijo para la versión: 14 916 caracteres, `sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY=` | Violación de CSP en consola al arrancar, y toasts sin estilos de posición ni animación |
| `react-style-singleton` 2.2.3, vía `react-remove-scroll-bar` 2.3.8 y `react-remove-scroll` 2.7.2 | Al abrir un componente modal de Radix: `Dialog`, `Sheet`, `AlertDialog`, `Select` y `DropdownMenu` (modal por defecto, incluido el selector de tema) | Variable: incluye el ancho de la barra de desplazamiento y los márgenes del `body`, en px | Violación en consola, y no se bloquea el scroll del fondo ni se compensa el ancho de la barra |
| `react-dom` 19 (recursos `<style href precedence>`) | Solo si un componente renderiza `<style>` con `href` y `precedence` | — | No se usa: ningún componente lo renderiza |

`index.html` no tiene scripts, estilos ni atributos `style`. No hay `setAttribute('style', …)` en el bundle.

Opciones que no relajan la CSP con `'unsafe-inline'`:

| Opción | Para | Coste |
|---|---|---|
| A. Hash `'sha256-…'` en `style-src` | `sonner` | Tocar el `Caddyfile` (infraestructura). El hash cambia con cada versión de `sonner`: hace falta un test que lo recalcule desde `node_modules` y lo compare con el de Caddy, para que una actualización de Dependabot no rompa la CSP en silencio. No sirve para Radix (contenido variable). |
| B. Neutralizar `__insertCSS` en el build e importar `sonner/dist/styles.css` | `sonner` | Un plugin de Vite propio que modifica el código de una dependencia. Si cambia el nombre de la función, el plugin debe fallar en el build, no en silencio. Sin cambios de CSP ni de comportamiento. |
| C. Sustituir `react-remove-scroll-bar` por un módulo propio (alias de Vite) que aplique lo mismo con CSSOM (`document.body.style`) | Radix | Mantener un sustituto de una dependencia transitiva con la misma API (clases y constantes que importa `react-remove-scroll`). Comportamiento equivalente, pero hay que revisarlo en cada actualización de Radix. |
| D. Radix sin bloqueo de scroll: `modal={false}` en `DropdownMenu` | Solo `DropdownMenu` | Cambia el comportamiento: el fondo se puede desplazar y se puede interactuar fuera con el menú abierto. `Dialog`, `Sheet` y `AlertDialog` no deben dejar de ser modales (foco atrapado, accesibilidad), y `Select` no tiene esa opción. |
| E. Nonce por respuesta (`react-style-singleton` lee `__webpack_nonce__`) | Radix | Caddy o nginx tendrían que generar un nonce por petición, ponerlo en la CSP y en el HTML. El HTML es estático y sin scripts inline, así que exigiría además leer el nonce de una `<meta>` en `main.tsx`. Es el cambio más grande y toca infraestructura. |

La única alternativa restante es `'unsafe-inline'` en `style-src` (nunca en `script-src`), que según D-28 solo se aplica con aprobación humana.
