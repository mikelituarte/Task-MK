# Módulo `projects`

Fase FE-F5: proyectos. Cubre el listado paginado, el alta, el resumen, la edición, el archivado y el desarchivado, con los permisos reflejados en la UI. Los miembros y las invitaciones llegan en FE-F6.

El contrato es el de `docs/backend/openapi.yaml`, con las reglas de [`docs/backend/projects.md`](../backend/projects.md). Sigue el patrón de [`auth.md`](auth.md).

## Capas (`src/modules/projects`)

| Capa | Contenido |
|---|---|
| `domain` | `Project`, `ProjectMember`, `ProjectRole`, `ProjectChanges`, el puerto `ProjectRepository` y las funciones puras `isOwner(project, userId)`, `canWrite(project)` y `findMember(project, userId)`. Además, las reglas de campo (`PROJECT_KEY_PATTERN`, longitudes, `isResourceId`) y los códigos de error que trata el módulo. Sin paquetes. |
| `infrastructure` | `createAxiosProjectRepository` (única capa con Axios y DTO), DTO con Zod y mappers. Mocks de MSW y arnés de tests en `__mocks__/`. |
| `application` | `ProjectsProvider` (Context con el repositorio), `projectKeys`, `useProjects(page)`, `useProject(projectId)`, las mutaciones y `useProjectPermissions(project)`, que cruza el proyecto con el usuario de `useSession` de `modules/auth`. |
| `ui` | Páginas, formularios con sus esquemas (`forms/*.schema.ts`), componentes, mensajes de error (`projectErrors.ts`), página de la URL (`pageParam.ts`) y textos (`texts.ts`). Nunca llama a la API. |
| `index.ts` | API pública (ver abajo). No exporta páginas (D-35). |

`app/providers/AppProviders` crea las dependencias reales con `createProjectsDependencies(httpClient)` y las inyecta con `ProjectsProvider`. Los tests de `app` usan `createTestProjects()` de `app/testing/TestProviders.tsx`, con el mismo Context.

### API pública (`index.ts`)

| Exporta | Uso |
|---|---|
| `Project`, `ProjectMember`, `ProjectRole` | Tipos para `tasks` (F7): miembros para el responsable y nombres. |
| `isOwner`, `canWrite`, `findMember` | Comprobaciones de rol y de archivado. `canDeleteTask` de F7 se apoya en `isOwner`. |
| `useProject(projectId)` | Detalle del proyecto, compartido en caché con el resumen y los ajustes. |
| `useProjectPermissions(project)` | `{ role, isOwner, canWrite }` del usuario actual. |
| `ProjectsProvider`, `createProjectsDependencies`, `ProjectsDependencies` | Inyección desde `app`. |

## Adaptador y DTO

| Operación | Petición | Respuesta |
|---|---|---|
| `list({ page, pageSize })` | `GET /projects?page&pageSize` | `Paginated<Project>`, con los archivados y del más reciente al más antiguo |
| `get(projectId)` | `GET /projects/:projectId` | `Project` |
| `create({ key, name, description? })` | `POST /projects` | `Project` (201) |
| `update(projectId, changes)` | `PATCH /projects/:projectId` con `name` o `description`, o ambos | `Project` |
| `archive(projectId)`, `unarchive(projectId)` | `POST …/archive` y `POST …/unarchive`, sin cuerpo | `Project` (idempotentes) |

- **Esquemas de respuesta sin `.strict()`** (D-08). Toleran campos adicionales y no esperan `_id`, `__v` ni campos internos (REQ-Z04). Una respuesta que no los cumple da `AppError` `contract`.
- **Mappers.** `description` vacía, ausente o `null` pasa a `undefined`. El `email` de un miembro solo existe en el dominio si llegó en la respuesta. El backend solo lo envía a un `owner` (SEC-017).
- **Payloads cerrados (REQ-Z03).** Los cuerpos se construyen campo a campo y nunca se reenvía un objeto recibido. `update` solo envía `name` y `description`, aunque el objeto traiga más claves.
- **ID mal formado.** Un `projectId` que no tiene 24 hexadecimales en minúsculas (por ejemplo, `/projects/p1` en la barra de direcciones) no sale a la red. Da el mismo «no encontrado» que un 404, en lugar del 400 de la validación. Además, el ID va con `encodeURIComponent`.

## Caché

| Clave | Contenido |
|---|---|
| `['projects','list',{ page, pageSize }]` | Una página del listado. `pageSize` es fijo: 20, el valor por defecto del backend. |
| `['projects','detail',projectId]` | El proyecto. Lo comparten el resumen, los ajustes y, en F7, las tareas. |

`staleTime` de 30 segundos en las dos: al pasar entre resumen, ajustes y tareas no se repite la petición. Se refrescan al recuperar el foco. Al cambiar de página, el listado mantiene la anterior hasta que llega la nueva (`keepPreviousData`).

Las mutaciones **no son optimistas**:

| Resultado | Qué se hace |
|---|---|
| Éxito al crear, editar, archivar o desarchivar | El proyecto devuelto se escribe en su detalle con `setQueryData` y se invalidan las listas |
| 404 | Se invalida el detalle: al recargarse, la página muestra «no encontrado» |
| 403 `FORBIDDEN` | Se invalida el detalle, porque el rol puede haber cambiado. La UI muestra la falta de permiso |
| 422 `PROJECT_ARCHIVED` | Se invalidan el detalle y las listas. La UI muestra un toast |
| Otros (400, 409, 422 `QUOTA_EXCEEDED`, 429, red) | No se invalida nada |

## Pantallas

| Ruta | Contenido |
|---|---|
| `/projects` | Tabla con clave, nombre (enlace al resumen), distintivo de archivado, rol del usuario, número de miembros y fecha de alta. Paginación y botón «Nuevo proyecto». |
| `/projects/:projectId` | Resumen (D-34): nombre, clave, descripción y miembros. El email solo aparece si la respuesta lo incluye. Enlace a tareas y, solo para un `owner`, a ajustes. Sin recuentos. |
| `/projects/:projectId/settings` | Solo `owner`: edición de `name` y `description`, y archivar o desarchivar. Un `member` ve la falta de permiso con enlace al resumen (D-36). |

- **Página en la URL (D-02).** Solo `?page=N`, y la primera página no aparece. Un valor no válido (no entero, menor que 1, mayor que 1000 o con ceros a la izquierda) se trata como 1 y no se envía al backend. Una página fuera de rango, vacía aunque haya proyectos, se sustituye en la URL (`replace`) por la última con datos.
- **Alta.** Se hace en un `Dialog` sobre el listado, porque la tabla de rutas de F3 no tiene `/projects/new`. Tras crear, se navega al resumen del proyecto nuevo. `key` se convierte a mayúsculas mientras se escribe y se valida con `^[A-Z]{2,6}$`. Los dígitos, espacios, acentos y la `ñ` muestran el error en el campo. `key` no se recorta, igual que en el backend. `name` (de 3 a 100) y `description` (hasta 2000) se recortan antes de validar. Una `description` vacía no se envía.
- **Edición.** Se comparan los valores recortados con los del proyecto. Solo se envían los campos que cambian. Si no cambia nada, «Guardar» queda deshabilitado y no hay petición, porque `{}` da 400. Vaciar la descripción envía `""`.
- **Archivar** pide confirmación con un `AlertDialog`. **Desarchivar** no la pide: es reversible y no destruye nada.
- **Descripción** como texto plano (`whitespace-pre-wrap`): conserva los saltos de línea, sin enlaces ni markdown. Los nombres de proyectos y miembros se pintan siempre como texto.

### Permisos y errores (comodidad; decide el backend)

| Situación | UI |
|---|---|
| 404, inexistente o sin acceso | «Proyecto no encontrado. No existe o no tienes acceso a él.», sin el mensaje del backend ni el motivo (SEC-015, REQ-Z01). Un 404 tras una recarga manda aunque haya datos anteriores en caché. |
| `member` | Sin enlace a ajustes ni acciones de `owner`. En los ajustes, falta de permiso (D-36). |
| Usuario sin confirmar (`/auth/me` con error temporal) | Se trata como no `owner`: nunca se muestran acciones de más. |
| Proyecto archivado | Aviso de solo lectura. En los ajustes, el formulario se deshabilita y no tiene botón de guardar. El `owner` solo puede desarchivar. |
| 422 `PROJECT_ARCHIVED` | Toast, e invalidación del proyecto, que pasa a solo lectura. |
| 403 `FORBIDDEN` | Toast de falta de permiso, e invalidación del proyecto. Si el rol bajó a `member`, los ajustes muestran la falta de permiso. |
| 409 `PROJECT_KEY_TAKEN` | Error en el campo `key`, con el foco en él. |
| 422 `QUOTA_EXCEEDED` | Mensaje específico en el diálogo de alta: la cuota de 50 cuenta las pertenencias, también las de proyectos archivados (REQ-Z09). |
| 400 con `details` | Cada mensaje en su campo (`applyFieldErrors`). |
| 429 | Espera de `Retry-After` (D-40), con los textos compartidos de `shared/ui/form`. |

## Componentes de formulario compartidos

`FormField`, `FormTextareaField` y `formErrors.ts` (`hasErrorCode`, `errorMessage` y `applyFieldErrors`) están en `shared/ui/form`. Antes vivían en `modules/auth/ui`. Se movieron en FE-F5 porque `projects` no puede importar el interior de `auth` (§3.4, regla 5). Los textos del 429 pasaron a `sharedTexts.form`, y `authTexts.errors.rateLimited` los reexpone sin cambios. Los tests de `auth` no cambiaron.

## CSP

`Dialog` (alta) y `AlertDialog` (archivar) usan Radix con bloqueo de scroll. Pasan por la solución B + C de FE-F3: `react-remove-scroll-bar` con alias a `shared/ui/scroll-lock`, que aplica estilos por CSSOM. Es el mismo camino que el `AlertDialog` de la baja de cuenta. FE-F5 no usa `Select`. `smoke-csp` solo carga `/login`: la fixture de F8 (`critical-flow`, que crea un proyecto) comprobará estas pantallas.

## Tests

| Fichero | Qué cubre |
|---|---|
| `domain/permissions.test.ts` | `isOwner` sale de `members[].role` y no de `createdBy`; `canWrite` en archivados; `findMember` |
| `infrastructure/mappers.test.ts` | DTO y mappers: `description` y `email` normalizados, campos adicionales tolerados y rechazos del esquema |
| `infrastructure/AxiosProjectRepository.test.ts` | Cada operación con MSW: payloads cerrados (también con claves de más), 400, 403, 404, 409, 422 y `contract`, e ID mal formado sin petición |
| `application/hooks.test.tsx` | Consultas y mutaciones: escritura del detalle, invalidación de listas y de errores «desfasados» |
| `ui/forms/schemas.test.ts` | Límites de `key`, `name` y `description`, `projectChanges` y la página de la URL |
| `ui/pages/ProjectsPage.test.tsx` | Listado, vacío, paginación en la URL, página no válida o fuera de rango, y alta (mayúsculas, validación, 400, 409 y 422) |
| `ui/pages/ProjectOverviewPage.test.tsx` | `owner` frente a `member` (ajustes y email), descripción inerte, archivado, 404 sin motivo e ID mal formado |
| `ui/pages/ProjectSettingsPage.test.tsx` | `owner` frente a `member`, edición sin cambios o con cambios parciales, 400, 422 `PROJECT_ARCHIVED`, 403 y 404 al guardar, y archivar o desarchivar con la tabla de archivados |

El backend falso (`__mocks__/projectsServer.ts`) sigue el orden del real: CSRF, validación, 404, 403 y 422. Solo envía `email` a un `owner`. También sirve `GET /auth/csrf` y `GET /auth/me`, para que los tests de páginas usen el cliente HTTP real con el módulo `auth` real (`withAuth` del arnés).
