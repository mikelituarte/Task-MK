# Tareas

Módulo `tasks` (BE-F7): alta, listado con filtros, búsqueda y orden, detalle, edición, cambio de estado y borrado lógico. Código en `backend/src/modules/tasks/`. Contrato HTTP en [`openapi.yaml`](openapi.yaml).

`tasks` es el módulo de referencia del backend (D-44): las plantillas del skill de F9 parten de él.

## Estructura

| Capa | Contenido |
|---|---|
| `domain` | Entidad `Task` (`changeStatus` y `edit`), constantes (estados, prioridades, tipos, longitudes, rango de `dueDate`, máximo de `estimate`, cuota), errores y puertos `TaskRepository`, `TaskCodeSequence` y `ProjectMembershipChecker` |
| `application` | `TaskAccessGuard`, su puerto interno `access/UnscopedTaskLookup.ts` y los casos de uso `CreateTask`, `ListTasks`, `GetTask`, `UpdateTask`, `ChangeTaskStatus` y `DeleteTask`, uno por fichero |
| `infrastructure/persistence` | `MongoTaskRepository`, `MongoUnscopedTaskLookup`, `MongoTaskCodeSequence` y los fakes `InMemoryTaskRepository`, `InMemoryTaskCodeSequence` e `InMemoryProjectMembershipChecker` |
| `infrastructure/http` | Rutas del manifiesto (`taskRoutes.ts`), esquemas Zod de entrada y de respuesta, y el DTO |
| `index.ts` | Composición del módulo (`createTasksModule`) |

`tasks` solo conoce `projects` a través del puerto **`ProjectMembershipChecker`** (plan-backend §3.5). Se define en `tasks/domain/ports.ts` y lo implementa `createProjectMembershipLookup(db)`, exportado por `projects/index.ts` sobre `MongoProjectRepository.findForMember`. Para un usuario dado, devuelve el rol, `archived` y `key` del proyecto, o `null` si no es miembro, y comprueba si un `assigneeId` es miembro. Nunca carga un proyecto sin actor. `src/composition.ts` lo cablea con `taskQuota` inyectable, como `projectQuota` y `memberQuota`.

`tasks` no importa los errores de `projects`: declara sus propias clases con los mismos códigos (`PROJECT_NOT_FOUND`, `PROJECT_ARCHIVED`, `FORBIDDEN`, `QUOTA_EXCEEDED`).

## Barrera contra BOLA (§3.6)

`TaskAccessGuard.loadForMember(taskId, userId)`:

1. carga la tarea no eliminada con el puerto interno `UnscopedTaskLookup`;
2. comprueba la pertenencia a **su** proyecto con `ProjectMembershipChecker`.

Inexistente, eliminada y «de un proyecto del que no es miembro» dan el mismo `TaskNotFoundError`, es decir, el mismo 404 `TASK_NOT_FOUND`: mismo código, mensaje y `details`. Solo cambia `requestId`. `loadProjectForMember(projectId, userId)` hace lo mismo para las rutas `/projects/:projectId/tasks` (404 `PROJECT_NOT_FOUND`).

`TaskRepository` no tiene ninguna lectura por ID. Todos sus métodos reciben la tarea ya cargada por el guard o el `projectId` ya comprobado, y lo incluyen en el filtro.

**Regla de ESLint.** La lectura sin actor vive solo en `application/access/UnscopedTaskLookup.ts`. `no-restricted-imports` (en `backend/eslint.config.js`) impide importar ese fichero, por alias o por ruta relativa, y el nombre `MongoUnscopedTaskLookup` de `MongoTaskRepository`. Las únicas excepciones son:

- `TaskAccessGuard.ts` y su test;
- los adaptadores de `infrastructure/persistence`, que lo implementan;
- `tasks/index.ts`, que lo cablea.

En la configuración plana, el último bloque que coincide sustituye las opciones de la regla. Por eso cada bloque repite su lista de paquetes prohibidos, y `test/lint/boundaries.test.ts` comprueba que la barrera no la pierde. El mismo test comprueba que un caso de uso, las rutas o `composition.ts` que importen el puerto hacen fallar `make lint`.

Orden dentro del caso de uso (§3.7): pertenencia (404) → rol (403, solo en eliminar) → archivado (422) → regla de negocio (422).

## Reglas

Decisiones de BE-F7, aprobadas el 2026-12-20 sobre lo que los planes no fijaban:

| Punto | Regla |
|---|---|
| `title` | De 3 a 200 caracteres **después de recortar** los espacios de los extremos. Uno de solo espacios da 400 |
| `description` | Hasta 10 000 caracteres después de recortar. Siempre string, vacío si no se indicó (D-17). `""` la vacía. Los saltos de línea interiores se conservan |
| `dueDate` | Instante ISO 8601 en UTC con `Z` (D-47); un desplazamiento como `+02:00` da 400. Fecha de calendario real (`2027-02-30` da 400). Desde `2000-01-01T00:00:00Z` (incluido) hasta `2100-01-01T00:00:00Z` (excluido). **Se admiten fechas pasadas**, para que una tarea vencida se pueda editar reenviando su fecha. La respuesta usa `toISOString()` |
| `estimate` | Número JSON entero de 0 a 1 000 000. `1.5`, `-1`, `"3"` y `1e308` dan 400. El plan no fija la unidad: el máximo es solo una cota |
| Alta | Siempre en `todo`, `priority` `medium` por defecto, `reporterId` = actor. `null` en `assigneeId`, `dueDate` y `estimate` equivale a omitirlos |
| `PATCH` | Lista cerrada: `title`, `description`, `priority`, `type`, `assigneeId`, `dueDate` y `estimate`, al menos uno. `{}` o cualquier otra clave (`status`, `projectId`, `reporterId`, `code`, `deletedAt`, `id`, `createdAt`…) dan 400 (REQ-Z03). `null` vacía `assigneeId`, `dueDate` y `estimate`. Repetir los valores actuales escribe igualmente y actualiza `updatedAt`, como `PATCH /projects` |
| `assigneeId` | En `POST` se comprueba siempre que no sea `null`. En `PATCH`, solo si cambia respecto a la tarea (D-34): una tarea asignada a un antiguo miembro se edita sin tocarlo, o reenviándolo igual |
| Estado | Solo por `PATCH /tasks/:taskId/status` y `task.changeStatus`, con transiciones libres (D-27). El mismo estado responde 200 sin escribir ni tocar `updatedAt` |
| Eliminar | `owner` del proyecto o autor (`reporterId`); si no, 403 `FORBIDDEN` con `abuse.forbidden`. Orden 404 → 403 → 422: un `member` no autor recibe 403 también en un proyecto archivado. Una tarea ya eliminada da 404 |
| Archivados | Crear, editar, cambiar de estado y eliminar dan 422 `PROJECT_ARCHIVED`. Listar y consultar, 200 (REQ-Z06). La comprobación lee el proyecto y escribe en otra colección: ventana mínima aceptada (§4.5) |

### Escrituras

- `$set` se construye desde la entidad, campo a campo, nunca desde el body (§4.1). `UpdateTask` escribe solo los campos editados más `updatedAt`; `ChangeTaskStatus`, solo `status` y `updatedAt`. Así un cambio de estado no pisa una edición simultánea. Entre dos ediciones simultáneas gana la última (riesgo aceptado).
- Toda escritura es un `findOneAndUpdate` o `updateOne` condicional por `_id`, `projectId` y `deletedAt: null`. Si la tarea se eliminó entretanto, no casa y se responde 404: una edición nunca resucita una tarea.
- Eliminar fija `deletedAt` y `deletedBy` con un único `updateOne` condicional. No cambia `updatedAt`. El índice TTL de M2 purga la tarea a los 90 días.

### Filtro único de no eliminadas (REQ-Z07)

`notDeleted(filter)` en `MongoTaskRepository.ts` añade `deletedAt: null` a **toda** consulta y escritura del repositorio y del puerto interno del guard: lecturas, listado, conteo del listado, búsqueda y escrituras. Es además la expresión de los índices parciales de M1: sin ella no se usan.

**Única excepción:** `countForQuota(projectId)`, que cuenta también las eliminadas aún no purgadas (D-25). No devuelve ni modifica ninguna tarea. `InMemoryTaskRepository` respeta el mismo contrato.

### Cuota de 10 000 tareas (D-25)

Cuenta todos los documentos del proyecto, **incluidas las eliminadas** aún no purgadas: el fin es proteger el disco, y los `code` siguen consumiéndose. Una tarea eliminada libera su hueco de la cuota a los 90 días, cuando se purga.

Se comprueba antes de insertar, sin compensación. Con altas simultáneas puede excederse levemente; §4.5 lo acepta, frenado por el límite de 60 mutaciones/min por usuario. A diferencia de `CreateProject`, aquí no se vuelve a contar y borrar, porque compensar exigiría un borrado físico de una tarea ya visible.

### Contador de `code` (§4.5)

`code` es `<KEY>-<n>` con la `key` que devuelve `ProjectMembershipChecker`. `n` sale de `counters` (`_id` = `projectId`) con `findOneAndUpdate`, `$inc` y `upsert`.

- Dos `upsert` simultáneos sobre un proyecto sin contador pueden chocar en el `_id`. Esa colisión se reintenta **una vez**, y el reintento ya encuentra el documento.
- Se admiten huecos: un alta que falla después del contador consume su número.
- Nunca se reutiliza un `code`: el contador sobrevive a la purga, y `tasks_project_code_unique` no es parcial.
- `CreateTask` pide el número después de comprobar la cuota y el `assigneeId`, así que un 422 no consume `code`.

## Listado

`GET /projects/:projectId/tasks`: pertenencia primero (404). `projectId` va siempre en el filtro. Permitido en archivados.

| Parámetro | Regla |
|---|---|
| `status`, `priority`, `type` | Un valor de su lista cerrada |
| `assigneeId` | Un ID de 24 hexadecimales. No hay valor para «sin asignar» |
| `q` | Hasta 100 caracteres; tras recortar, al menos uno. Solo entra como valor de `$search` |
| `sort` | `createdAt`, `updatedAt`, `dueDate`, `priority` o `status`, con `-` opcional. Por defecto `-createdAt` |
| `page`, `pageSize` | De 1 a 1000 (por defecto 1) y de 1 a 100 (por defecto 20) |

Un parámetro repetido llega como array y uno con forma de objeto (`status[$ne]`) como clave literal: los dos dan 400, igual que una clave desconocida o con `$` o `.` (REQ-Z08). Los filtros se mapean a la consulta desde valores ya validados por Zod.

### Orden semántico (D-24)

Una agregación con este orden de etapas:

1. `$match` con `projectId`, `deletedAt: null`, los filtros y, si hay, `$text`. Va primero para usar los índices y porque `$text` lo exige.
2. Para `priority` y `status`, un `$addFields` con un rango calculado (`$indexOfArray` sobre la lista semántica). Para `dueDate`, un indicador de «sin fecha» (`$cond`).
3. `$sort`.
4. `$skip` y `$limit`.
5. `$unset` de los campos calculados.

Reglas del orden:

- `priority`: `low < medium < high < critical`. `status`: `todo`, `in_progress`, `in_review`, `done`, `blocked`.
- En `dueDate` y `-dueDate`, las tareas sin fecha van **siempre al final**.
- El desempate es `_id` en la misma dirección que el criterio. Todos los órdenes son totales y estables entre páginas.

No usa JavaScript de servidor: es compatible con `--noscripting`.

### Búsqueda `q`

Usa solo `$text` sobre `tasks_text` (`title` y `description`, `default_language: 'spanish'`, D-26). Nada de `$regex`.

`q` es **texto literal**: `literalTextSearch` quita las comillas (que en `$text` forman frases) y el `-` al inicio de cada término (que niega). El `-` interior ya separa términos en `$text`. Basta con que coincida uno de los términos, como en `$text`. Si no queda ningún término, la respuesta es una página vacía, sin consultar.

Con `q` y sin `sort`, el orden sigue siendo `-createdAt`: no hay orden por relevancia (`textScore`).

### Total

`meta.total` sale de un `countDocuments` aparte con el mismo filtro, en paralelo con la página. Recorre el índice (`COUNT_SCAN`) sin pasar documentos. Con `$facet`, todas las coincidencias pasarían enteras a la etapa: hasta 10 000 tareas con descripciones de hasta 10 000 caracteres, muy cerca del límite de 100 MB por etapa, y sin índices dentro de `$facet`. El coste es que las dos consultas no son atómicas entre sí: con escrituras simultáneas, `total` puede desfasarse levemente.

## DTO

El mapper escribe cada campo de forma explícita: nunca salen `_id`, `deletedAt` ni `deletedBy` (REQ-Z04).

`Task`: `id`, `projectId`, `code`, `title`, `description`, `status`, `priority`, `type`, `assigneeId`, `reporterId`, `dueDate`, `estimate`, `createdAt` y `updatedAt`. Todos llegan siempre: `description` como string y `assigneeId`, `dueDate` y `estimate` como `null` si no tienen valor (D-17). En Mongo se guardan igual, `null` explícito y nunca ausente.

## Límites y eventos

Todas las rutas usan el límite general con sesión: 300 peticiones/min por usuario, de ellas 60 mutaciones. §8.5 no fija un límite específico de tareas. Las mutaciones exigen CSRF de sesión.

| Evento | Cuándo | `details` |
|---|---|---|
| `task.deleted` | Se elimina una tarea | `projectId`, `taskId` |
| `abuse.forbidden` | Un `member` no autor intenta eliminar (403) | `projectId`, `taskId` |

Además de los campos comunes (`event`, `userId`, `ip`, `requestId`, `result`), ningún evento ni log incluye `title`, `description` ni `code`. `code` no aporta nada sobre `taskId` y lleva la `key` del proyecto.

## Tests

| Fichero | Qué cubre |
|---|---|
| `src/modules/tasks/domain/Task.test.ts` | Alta con vacíos D-17, transiciones libres, mismo estado sin `updatedAt`, `edit` con la lista cerrada |
| `src/modules/tasks/application/TaskAccessGuard.test.ts` | Tarea inexistente, ajena y eliminada: el mismo error |
| `src/modules/tasks/application/useCases.test.ts` | Casos de uso con fakes: orden de errores de alta, cuota contando eliminadas, `code` sin reutilizar, listado, D-34 con un exmiembro, borrado en carrera con la edición, mismo estado, 404 → 403 → 422 al eliminar y eventos |
| `src/modules/tasks/infrastructure/persistence/mongo.test.ts` | Contra `mongod` con `--noscripting`:<br>- REQ-Z07 sobre **todos** los métodos de `MongoTaskRepository` e `InMemoryTaskRepository`; un método nuevo sin cubrir hace fallar el test;<br>- `null` explícitos;<br>- estado y edición sin pisarse;<br>- contador concurrente, con y sin documento previo, y su reintento;<br>- altas concurrentes sin `code` duplicados;<br>- borrar y volver a crear;<br>- borrar y editar a la vez;<br>- orden semántico, `null` de `dueDate` y paginación estable en todos los órdenes;<br>- búsqueda con lematización, sin eliminadas ni otros proyectos, y `q` literal.<br>Cada prueba de concurrencia se repite 5 veces |
| `src/modules/tasks/infrastructure/persistence/explain.mongo.test.ts` | `explain` de las consultas reales del listado, del conteo, del guard y de la cuota (ver [`persistence.md`](persistence.md#consultas-de-tasks-be-f7)) |
| `test/api/tasks.test.ts` | Por ruta: 401, 403 sin CSRF o sin rol, 404 con el mismo cuerpo que un ID inexistente (también con tareas de otro proyecto donde el usuario es miembro), 400 de REQ-Z03 y REQ-Z08, camino feliz validado con Zod y sin `_id`, `deletedAt` ni `deletedBy`. Además: archivados (REQ-Z06), cuota inyectada (REQ-Z09), `ASSIGNEE_NOT_MEMBER` y D-34 con un miembro retirado por la API, búsqueda, orden, `code` tras borrar y `task.deleted` sin textos de la tarea |
| `test/api/matrix.test.ts` | Las seis rutas, con la columna `author` |
| `test/lint/boundaries.test.ts` | La regla de §3.6 |

Ayudantes en `test/support/tasks.ts`: rutas (`TASKS`) e `insertTask`, que escribe directamente en `mongod`.

## Diferencias de estructura con `auth` y `projects` (D-44)

`tasks` es la referencia. Estas diferencias quedan **listadas para otra PR**, sin corregirse aquí:

1. **Entidad con comportamiento.** `Task` es una clase con `changeStatus` y `edit`. `Project`, `ProjectInvitation`, `User` y `RefreshToken` son interfaces con funciones sueltas (`roleOf`, `isActive`…).
2. **Un caso de uso por fichero.** `projects` agrupa varios (`Members.ts`, `MyInvitations.ts`, `ProjectInvitations.ts`, `SetProjectArchived.ts`), y `auth` también (`AccountAdministration.ts`).
3. **Origen de los IDs.** `CreateTask` recibe el ID del `IdGenerator` compartido. `MongoProjectRepository`, `MongoInvitationRepository` y `MongoUserRepository` crean el `ObjectId` dentro del adaptador, e `InMemoryProjectRepository` tiene su propio `nextId()`.
4. **Puerto interno del guard.** Solo `tasks` lo necesita. `ProjectAccessGuard` usa un método del repositorio que ya lleva el actor en el filtro (`findForMember`).
5. **`request.ts` duplicado.** `actorOf` y `auditOf` están copiados en `projects/infrastructure/http` y `tasks/infrastructure/http`; podrían ir a `shared/infrastructure/http`.
6. **Tests de dominio.** `tasks` tiene `Task.test.ts` y un test propio del guard. `projects` cubre su dominio y su guard solo a través de los casos de uso.
7. **Cuota.** `CreateProject` vuelve a contar y compensa; `CreateTask` solo cuenta antes (decisión de BE-F7). Es una diferencia de regla, no de estructura, pero las plantillas deben dejar clara la elección.
