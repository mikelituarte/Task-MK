# Módulo `tasks`

Fase FE-F7. Cubre las tareas de un proyecto:

- la tabla paginada y el Kanban;
- los filtros, la búsqueda y el orden en la URL;
- el panel lateral de detalle y edición;
- el alta, el cambio de estado y la eliminación.

`tasks` es el **módulo de referencia** del frontend (D-11). Las diferencias de estructura con `auth` y `projects` están al final.

El contrato es el de `docs/backend/openapi.yaml`, con las reglas de [`docs/backend/tasks.md`](../backend/tasks.md). Sigue el patrón de [`projects.md`](projects.md).

## Capas (`src/modules/tasks`)

| Capa | Contenido |
|---|---|
| `domain` | `Task`, los enums de estado, prioridad y tipo, `CreateTaskInput`, `TaskChanges` y el puerto `TaskRepository`. Además, las funciones puras:<br>- `canDeleteTask` (`owner` o `reporterId`);<br>- `taskChanges` (diferencias del `PATCH`);<br>- `dueDate` (conversión en UTC);<br>- filtros de la URL (`parseTaskFilters`, `taskFiltersToEntries`, `withFilterChange`, `boardFiltersOf`).<br>También las reglas de campo (`rules.ts`) y los códigos de error. Sin paquetes. |
| `infrastructure` | `createAxiosTaskRepository` (única capa con Axios y DTO), DTO con Zod y mappers. El backend falso de MSW y el arnés de tests están en `__mocks__/`. |
| `application` | Contiene:<br>- `TasksProvider` (Context con el repositorio) y `taskKeys`;<br>- las consultas `useTasks`, `useBoardColumn` y `useTask`;<br>- las mutaciones `useCreateTask`, `useUpdateTask`, `useDeleteTask` y `useChangeTaskStatus`;<br>- la caché optimista (`statusCache.ts`) y `taskViewStore`. |
| `ui` | Páginas, componentes, el formulario con su esquema (`forms/`), los mensajes de error (`taskErrors.ts`), los nombres de las personas (`people.ts`), el formato de `dueDate`, los filtros de la URL (`useTaskFilters.ts`) y los textos (`texts.ts`). Nunca llama a la API. |
| `index.ts` | Solo `TasksProvider`, `createTasksDependencies`, `TasksDependencies` y los tipos `Task`, `TaskStatus`, `TaskPriority` y `TaskType`. No exporta páginas (D-35), ni recuentos ni enlaces: el resumen del proyecto no muestra recuentos (D-34) y enlaza a las tareas por su ruta. |

`app/providers/AppProviders` crea las dependencias con `createTasksDependencies(httpClient)` y las inyecta con `TasksProvider`. Los tests de `app` usan `createTestTasks()` de `app/testing/TestProviders.tsx`.

**Uso de `projects`.** Solo a través de su `index.ts` (§3.4, regla 5):

- `useProject`, `useProjectPermissions`, `findMember` y los tipos;
- `invalidateAfterProjectError`, añadido a `projects/index.ts` en FE-F7.

**Sin componentes de `projects`.** `index.ts` no exporta componentes: el arranque lo importa para `ProjectsProvider`, y todo lo que exporte acabaría en el chunk principal en lugar de en el de su página (D-35). Por eso `tasks` tiene su propia carga del proyecto de la ruta (`TaskProjectGate`, con «no encontrado» sin motivo) y su aviso de archivado (`ArchivedProjectNotice`). Exportar desde `projects` los equivalentes añadía unos 4 kB gzip al chunk principal. `ConfirmDialog` se movió de `projects/ui/components` a `shared/ui`, sin cambios.

## Adaptador y DTO

| Operación | Petición | Respuesta |
|---|---|---|
| `list(projectId, query)` | `GET /projects/:projectId/tasks?…` | `Paginated<Task>` |
| `get(taskId)` | `GET /tasks/:taskId` | `Task` |
| `create(projectId, input)` | `POST /projects/:projectId/tasks` | `Task` (201) |
| `update(taskId, changes)` | `PATCH /tasks/:taskId` con solo los campos cambiados | `Task` |
| `changeStatus(taskId, status)` | `PATCH /tasks/:taskId/status` con `{ status }` | `Task` |
| `remove(taskId)` | `DELETE /tasks/:taskId` | Nada (204) |

- **Esquemas de respuesta sin `.strict()`** (D-08). El backend envía siempre todos los campos: `description` como `""` y `assigneeId`, `dueDate` y `estimate` como `null` si no tienen valor (D-17). Los esquemas aceptan también ausente o `null`. Los mappers normalizan esos vacíos a `undefined`, conservan `estimate: 0` y copian los campos uno a uno. Una respuesta que no cumple el esquema da `AppError` `contract`.
- **Payloads cerrados (REQ-Z03).** El alta y la edición se construyen campo a campo y nunca llevan `status`, `projectId`, `reporterId` ni `code`, aunque el objeto de entrada traiga esas claves. `status` solo va por su ruta. El alta omite los vacíos. La edición envía `null` para vaciar `assigneeId`, `dueDate` y `estimate`, y `""` para vaciar `description` (D-37). Un `update` sin cambios falla sin petición, porque `{}` da 400.
- **Query del listado (REQ-Z08).** Siempre lleva `page`, `pageSize` y `sort`. Los filtros solo se añaden si tienen un valor válido, cada uno con un único valor, y nunca se reenvía la URL. `q` vacío o de solo espacios no se envía, porque daría 400.
- **ID mal formado.** Un `projectId` o un `taskId` sin 24 hexadecimales en minúsculas no sale a la red. Da el mismo 404 que el backend (`PROJECT_NOT_FOUND` o `TASK_NOT_FOUND`), en lugar del 400 de la validación.

## Filtros en la URL (D-02)

La URL es la única fuente de los filtros, el orden y la página. `domain/filters.ts` los lee y los escribe, y `ui/useTaskFilters.ts` los conecta con React Router.

| Parámetro | Valores | Por defecto (no aparece en la URL) |
|---|---|---|
| `status`, `priority`, `type` | Un valor de su lista | Todos |
| `assigneeId` | 24 hexadecimales en minúsculas. No hay valor para «sin asignar» | Todos |
| `q` | De 1 a 100 caracteres tras recortar | Sin búsqueda |
| `sort` | `createdAt`, `updatedAt`, `dueDate`, `priority` o `status`, con `-` opcional | `-createdAt` |
| `page` | De 1 a 1000 | 1 |
| `pageSize` | De 1 a 100. La tabla ofrece 10, 20, 50 y 100 | 20 |

**Al leer la URL**, un valor inválido se descarta sin provocar un 400 ni reescribir la URL:

- valores fuera de su lista;
- `assigneeId` mal formado;
- `page` o `pageSize` fuera de rango;
- `q` vacío, de solo espacios o de más de 100 caracteres;
- **cualquier parámetro repetido**, que se descarta entero.

Las claves desconocidas se ignoran.

**Al escribir la URL**, la búsqueda se reconstruye desde los valores normalizados, así que lo que sobre desaparece con el primer cambio. Además:

- cambiar un filtro, el orden o el tamaño de página vuelve a la página 1;
- `q` se aplica 300 ms después de la última pulsación y sustituye la entrada del historial (`replace`). Los demás cambios añaden una entrada;
- una página fuera de rango con datos se sustituye por la última (`replace`).

**La vista tabla o Kanban** va en `taskViewStore`, no en la URL. Se persiste con `persist` (clave `taskmk:task-view`) y solo guarda `{ view }`. Es una preferencia del dispositivo, como el tema: no se resetea al terminar la sesión.

## Caché

| Clave | Contenido |
|---|---|
| `['tasks','list',projectId,'table',filters]` | Una página de la tabla. Con `keepPreviousData`. |
| `['tasks','list',projectId,'board',status,boardFilters]` | Una columna del Kanban (`useInfiniteQuery`, `pageSize` 100). `boardFilters` lleva los filtros y el orden, sin estado ni página. |
| `['tasks','detail',taskId]` | La tarea, para el panel. |

Todas las listas de un proyecto cuelgan de `taskKeys.lists(projectId)`. `staleTime` es de 30 s, como en `projects`.

| Mutación | Éxito | Error |
|---|---|---|
| Crear | `setQueryData` del detalle e invalidación de las listas | Ver abajo |
| Editar | `setQueryData` del detalle e invalidación de las listas | Ver abajo |
| Eliminar | Espera a `onDeleted` (el panel se cierra con `await navigate`), quita el detalle e invalida las listas | Ver abajo |
| Cambiar de estado | Optimista (ver abajo) | Rollback y aviso |

**Errores «desfasados»:**

- un 404 `TASK_NOT_FOUND` invalida el detalle y las listas, y el panel acaba en «no encontrado»;
- un 404 de proyecto, un 403 `FORBIDDEN` o un 422 `PROJECT_ARCHIVED` llaman a `invalidateAfterProjectError`. Se vuelve a pedir el proyecto, y la UI pasa a «no encontrado», pierde «Eliminar» o pasa a solo lectura.

### `useChangeTaskStatus`: actualización optimista

Es **un único hook** y solo lo llama `ui/components/StatusMenu.tsx`. La tabla, el Kanban y el panel pintan ese mismo componente. Añadir drag & drop solo tocaría la UI: bastaría con llamar al mismo hook al soltar.

1. **`onMutate`:** cancela las consultas del detalle y de las listas del proyecto y guarda una instantánea. Después:
   - **Detalle:** cambia `status`.
   - **Tabla**, cada página en caché: cambia `status` en su sitio, aunque haya filtro de estado, para que las filas no salten. `meta.total` no cambia.
   - **Kanban:** la tarjeta sale de su columna (`total − 1`) y entra arriba en la de destino (`total + 1`), si esa columna está en caché con los mismos filtros. La posición exacta la corrige la invalidación.
2. **Error** (422, red, 404, 403…): restaura la instantánea entera, avisa con un toast e invalida como en los errores «desfasados». El aviso va en las opciones del hook y no en `mutate`, porque en el Kanban la tarjeta se desmonta al cambiar de columna.
3. **`onSettled`:** invalida las listas y el detalle, solo si no queda otro cambio de estado en curso del mismo proyecto (`isMutating`). Así los cambios seguidos no parpadean.

El estado actual aparece marcado y desactivado en el menú, así que elegirlo no lanza petición. Un rollback restaura la instantánea de su propio cambio. Con dos cambios simultáneos sobre tareas distintas que fallan, la invalidación final corrige el estado.

## Pantallas

| Ruta | Pantalla |
|---|---|
| `/projects/:projectId/tasks` | `TasksPage` (con `TaskProjectGate`): cabecera, alta, aviso de archivado, filtros, selector de vista y tabla o Kanban |
| `/projects/:projectId/tasks/:taskId` | `TaskDetailPage`: panel lateral (`Sheet`) sobre la lista. Recibe el proyecto por el contexto del `Outlet` |

- **Tabla:** columnas de código, título (enlace al panel), estado (`StatusMenu`), prioridad, tipo, asignado y vencimiento. Debajo, el tamaño de página y la paginación.
- **Kanban:** una columna (`section` con encabezado «Estado (total)») por estado. Con filtro de estado, solo esa columna. Cada columna hace su propia consulta, con «Cargar más» mientras falten tarjetas. Sin drag & drop.
- **Enlaces al panel:** conservan `search`, y al cerrar el panel (Escape, botón o «Volver») se navega a la lista con los mismos filtros. Tras eliminar, el panel se cierra igual y un toast lo confirma.
- **Panel:**
  - muestra la tarea en lectura: estado, prioridad, tipo, asignado, autor, vencimiento, estimación, fechas y descripción;
  - con «Editar», el mismo formulario del alta se abre dentro del panel. «Guardar» está desactivado mientras no haya cambios;
  - «no encontrado» sin motivo con un 404, con un `taskId` mal formado y si `task.projectId` no coincide con `:projectId` (SEC-015).
- **Alta:** en un `Dialog`. La tarea nace en «Por hacer», con prioridad «Media» y tipo «Funcionalidad» por defecto.

### Formulario

| Campo | Regla |
|---|---|
| `title` | De 3 a 200 caracteres **tras recortar** |
| `description` | Hasta 10 000 tras recortar. Con el aviso de no pegar credenciales (SEC-051) |
| `priority`, `type` | `Select` con su lista |
| `assigneeId` | «Sin asignar» (`null`) o un miembro. Si la tarea está asignada a quien ya no es miembro, el valor se conserva como «Antiguo miembro» y el `PATCH` no lo envía si no cambia (D-34) |
| `dueDate` | `input type="date"` nativo, de `2000-01-01` a `2099-12-31`. Se envía como medianoche UTC (`…T00:00:00.000Z`) y se lee en UTC (D-37) |
| `estimate` | Entero de 0 a 1 000 000. Vacío, `null` |

**Errores del formulario:**

- un 422 `ASSIGNEE_NOT_MEMBER` va al campo «Asignado»;
- un 400 con `details`, a sus campos;
- el resto (archivado, cuota, 403, 404, 429…), a un mensaje general.

### Textos, nombres y fechas

- **Texto plano (REQ-C07).** El título y la descripción son texto de React: nunca HTML, enlaces automáticos ni markdown. La descripción conserva los saltos de línea con `white-space: pre-wrap`.
- **Nombres.** Se resuelven desde `project.members[]`. Un ID que ya no está muestra «Antiguo miembro» (D-19), en el asignado y en el autor.
- **`dueDate`.** Se muestra solo la fecha, con `formatDate(…, { timeZone: 'UTC' })`.

### Permisos y errores (comodidad; decide el backend)

| Situación | UI |
|---|---|
| Proyecto archivado | `ArchivedProjectNotice` en la lista y en el panel. Sin alta, edición, eliminación ni cambio de estado: el estado se muestra como distintivo |
| Eliminar | Solo `owner` o autor (`canDeleteTask`), con confirmación (`ConfirmDialog`). Sin usuario confirmado, nadie |
| 404 de proyecto | «Proyecto no encontrado» (`TaskProjectGate`), sin indicar el motivo |
| 404 de tarea | «Tarea no encontrada» en el panel, sin indicar el motivo |
| 403 | «No tienes permiso para esta acción. Puede que haya cambiado tu rol en el proyecto.» |
| 422 `PROJECT_ARCHIVED` | Mensaje de archivado y el proyecto se invalida: la UI pasa a solo lectura |
| 422 `QUOTA_EXCEEDED` | Mensaje propio: 10 000 tareas, también las eliminadas en los últimos 90 días (REQ-Z09) |
| 422 `ASSIGNEE_NOT_MEMBER` | En el campo «Asignado» |
| 400 con `details` | Cada mensaje en su campo |

### Nombres accesibles estables (para F8)

| Elemento | Nombre |
|---|---|
| Enlace al panel | El título de la tarea |
| Botón de estado | «Cambiar estado de `<código>`, ahora `<estado>`» |
| Columna del Kanban | «`<estado>` (`<total>`)» (región) |
| «Cargar más» | «Cargar más tareas en `<estado>`» |
| Panel | Diálogo con el título de la tarea; «Tarea no encontrada» si no existe |
| Formularios | «Nueva tarea» y «Editar `<código>`» |
| Vista | Botones «Tabla» y «Kanban» con `aria-pressed`, en el grupo «Vista» |
| Filtros | Región `search` «Filtros», con el campo «Buscar» y los combos «Estado», «Prioridad», «Tipo», «Asignado» y «Ordenar por» |

## CSP

Estos componentes pueden inyectar estilos:

- **`Sheet`, `Dialog` y `AlertDialog`:** bloquean el scroll. Pasan por la solución B + C de FE-F3: `react-remove-scroll-bar` con alias a `shared/ui/scroll-lock`, que aplica los estilos por CSSOM.
- **`DropdownMenu` y `Select`:** bloquean el scroll por la misma vía y posicionan su contenido con estilos en línea vía CSSOM (`style` de React), sin elementos `<style>`.
- **Toasts:** usan el mismo `Toaster` de sonner, con el hash fijo de FE-F3.

`smoke-csp` solo carga `/login`. La fixture de F8 (`critical-flow`) comprobará estas pantallas.

## Tests

| Fichero | Qué cubre |
|---|---|
| `domain/filters.test.ts` | Lectura de la URL con cada valor inválido descartado, ida y vuelta, vuelta a la página 1 y filtros del Kanban |
| `domain/dueDate.test.ts` | Conversión en UTC con la zona del proceso en `America/Los_Angeles` y fechas de calendario reales |
| `domain/changes.test.ts` | `PATCH` con solo los cambios, la misma fecha escrita de otra forma, vaciar con `null` y `""`, y antiguo miembro |
| `domain/permissions.test.ts` | `canDeleteTask` con `owner`, autor, otro `member` y sin usuario |
| `infrastructure/mappers.test.ts` | Vacíos normalizados, ausentes y `estimate: 0` |
| `infrastructure/AxiosTaskRepository.test.ts` | Cada operación con MSW:<br>- query solo con claves válidas;<br>- payloads cerrados, también con claves de más;<br>- `update` sin cambios sin petición;<br>- ruta propia del estado;<br>- 400, 403, 404, 422 (`ASSIGNEE_NOT_MEMBER`, `QUOTA_EXCEEDED`, `PROJECT_ARCHIVED`) y `contract`;<br>- ID mal formado y tarea de otro proyecto |
| `application/hooks.test.tsx` | Consultas y «cargar más»:<br>- actualización optimista en la tabla y en el Kanban, con rollback ante un 422 y ante un error de red;<br>- invalidación al terminar;<br>- caché al crear, editar y eliminar, y errores «desfasados»;<br>- `taskViewStore` |
| `ui/forms/taskForm.schema.test.ts` | Límites de cada campo tras recortar y conversión a la petición |
| `ui/pages/TasksPage.test.tsx` | Tabla, vacíos y 404:<br>- la URL reproduce la vista al recargar;<br>- un test por cada valor inválido, que comprueba la petición que llega a MSW (REQ-Z08);<br>- cambio de filtros con vuelta a la página 1, búsqueda con espera, paginación y página fuera de rango;<br>- Kanban por columnas con «cargar más»;<br>- archivados y roles |
| `ui/pages/TaskStatus.test.tsx` | Cambio inmediato y rollback en la tabla y en el Kanban (422 y red), el estado actual sin petición, el cambio solo con teclado y el panel |
| `ui/pages/TaskDetailPage.test.tsx` | Panel y formulario:<br>- 404, otro proyecto e ID mal formado;<br>- filtros conservados al abrir y cerrar;<br>- texto inerte (REQ-C07);<br>- edición con solo los cambios, sin cambios, vaciar, validación, 400, 422 `PROJECT_ARCHIVED` y 404 desfasado;<br>- antiguo miembro y `ASSIGNEE_NOT_MEMBER`;<br>- `dueDate` con otra zona horaria;<br>- eliminar con los tres roles, confirmación y 403;<br>- archivado;<br>- alta con payload cerrado, aviso de credenciales, cuota y 404 |

**El backend falso** (`__mocks__/tasksServer.ts`):

- sigue el orden del real: CSRF, validación, 404, 403 (solo eliminar) y 422;
- valida la query del listado como el backend: una clave desconocida, un valor fuera de su lista o un parámetro repetido dan 400;
- sirve `GET /auth/csrf`, `GET /auth/me` y `GET /projects/:projectId` para los tests de páginas.

**El arnés** (`__mocks__/tasksHarness.tsx`) monta las rutas. Recibe los providers de `auth` y `projects` con `withModules`, porque `infrastructure` no puede importarlos. `Select` y `DropdownMenu` de Radix necesitan en jsdom `stubPointerApis()`. Los tests de página cierran los toasts en `afterEach`, porque el store de sonner es global.

## Diferencias de estructura con `auth` y `projects` (D-11)

`tasks` es la referencia. Estas diferencias quedan **listadas para F9**, sin corregirse aquí:

1. **Filtros y página de la URL.**
   - `tasks` normaliza los parámetros en `domain/filters.ts` (puro, con tests de dominio) y los conecta en `ui/useTaskFilters.ts`.
   - `projects` tiene `ui/pageParam.ts` y `ui/usePageParam.ts`, solo con `page`.
   - `useClampToLastPage` está duplicado en los dos módulos; podría ir a `shared`.
2. **Diferencias del `PATCH`.** `taskChanges` vive en `domain/changes.ts`. En `projects`, `projectChanges` vive en `ui/forms/editProject.schema.ts`.
3. **Un formulario para alta y edición.** `TaskForm` sirve para los dos, con `taskForm.schema.ts`. `projects` y `auth` tienen un formulario y un esquema por operación (`CreateProjectForm`, `EditProjectForm`…).
4. **`Select` con etiqueta.** `tasks` tiene `OptionSelect` (etiqueta, ayuda y error accesibles). `projects` tiene `RoleSelect` sin etiqueta propia. Es candidato a `shared/ui/form`, junto a `FormField`.
5. **`isResourceId` duplicado.** Lo tienen `projects/domain/rules.ts` y `tasks/domain/rules.ts`. Podría ir a `shared/domain`.
6. **`stubPointerApis` duplicado** en `projectsHarness` y `tasksHarness`.
7. **Arnés de tests.**
   - `tasks` usa `withModules` (auth + projects) y `renderTasksScenario`. Cada test de página declara sus rutas, porque un fichero de `ui` que no es test no puede importar `pages` ni `infrastructure`.
   - `projects` usa `withAuth` y `renderProjectsRoutes`.
8. **Tests de dominio.** `tasks` y `projects` los tienen (`domain/*.test.ts`); `auth` no.
9. **Tests de esquemas.** `tasks` tiene uno por esquema (`taskForm.schema.test.ts`). `auth` y `projects` agrupan los suyos en `ui/forms/schemas.test.ts`.
10. **Avisos que sobreviven al desmontaje.** `useChangeTaskStatus` acepta `onError` en las opciones del hook y `useDeleteTask` acepta `onDeleted`, porque el componente que lanza la mutación puede desmontarse. `projects` usa los callbacks de `mutate` o espera con `mutateAsync`.
11. **Carga del proyecto y aviso de archivado duplicados.** `TaskProjectGate` y `ArchivedProjectNotice` repiten `ProjectGate` y `ArchivedNotice` de `projects`, que no pueden exportarse por `index.ts` sin entrar en el chunk principal. F9 puede valorar un componente genérico en `shared/ui` que reciba el estado de la consulta y los textos.
