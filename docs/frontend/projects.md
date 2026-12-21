# Módulo `projects`

Fases FE-F5 y FE-F6. FE-F5 cubre los proyectos: el listado paginado, el alta, el resumen, la edición, el archivado y el desarchivado, con los permisos reflejados en la UI. FE-F6 añade los miembros y las invitaciones: invitar, listar y cancelar invitaciones, `/invitations` con aceptar y rechazar, cambiar roles, quitar miembros, abandonar y el indicador de invitaciones pendientes.

El contrato es el de `docs/backend/openapi.yaml`, con las reglas de [`docs/backend/projects.md`](../backend/projects.md). Sigue el patrón de [`auth.md`](auth.md).

## Capas (`src/modules/projects`)

| Capa | Contenido |
|---|---|
| `domain` | `Project`, `ProjectMember`, `ProjectRole`, `ProjectChanges`, `ProjectInvitation`, `MyInvitation`, `InviteMemberInput`, el puerto `ProjectRepository` y las funciones puras `isOwner(project, userId)`, `canWrite(project)` y `findMember(project, userId)`. Además, las reglas de campo (`PROJECT_KEY_PATTERN`, longitudes, `isResourceId`) y los códigos de error que trata el módulo. Sin paquetes. |
| `infrastructure` | `createAxiosProjectRepository` (única capa con Axios y DTO), DTO con Zod y mappers. Mocks de MSW y arnés de tests en `__mocks__/`. |
| `application` | `ProjectsProvider` (Context con el repositorio), `projectKeys`, `invitationKeys`, `useProjects(page)`, `useProject(projectId)`, `useProjectInvitations`, `useMyInvitations`, `usePendingInvitationsCount`, las mutaciones de proyecto (`mutations.ts`) y de miembros e invitaciones (`membershipMutations.ts`) y `useProjectPermissions(project)`, que cruza el proyecto con el usuario de `useSession` de `modules/auth`. |
| `ui` | Páginas, formularios con sus esquemas (`forms/*.schema.ts`), componentes, mensajes de error (`projectErrors.ts`), página de la URL (`pageParam.ts` y `usePageParam.ts`) y textos (`texts.ts`). Nunca llama a la API. |
| `index.ts` | API pública (ver abajo). No exporta páginas (D-35). |

`app/providers/AppProviders` crea las dependencias reales con `createProjectsDependencies(httpClient)` y las inyecta con `ProjectsProvider`. Los tests de `app` usan `createTestProjects()` de `app/testing/TestProviders.tsx`, con el mismo Context.

### API pública (`index.ts`)

| Exporta | Uso |
|---|---|
| `Project`, `ProjectMember`, `ProjectRole` | Tipos para `tasks` (F7): miembros para el responsable y nombres. |
| `isOwner`, `canWrite`, `findMember` | Comprobaciones de rol y de archivado. `canDeleteTask` de F7 se apoya en `isOwner`. |
| `useProject(projectId)` | Detalle del proyecto, compartido en caché con el resumen y los ajustes. |
| `useProjectPermissions(project)` | `{ role, isOwner, canWrite }` del usuario actual. |
| `usePendingInvitationsCount()` | `meta.total` de mis invitaciones, para el indicador de `AppLayout` (F6). `undefined` mientras carga o si falla. |
| `ProjectsProvider`, `createProjectsDependencies`, `ProjectsDependencies` | Inyección desde `app`. |
| `ProjectGate`, `ArchivedNotice`, `invalidateAfterProjectError` | Para `tasks` (FE-F7): carga del proyecto de la ruta con «no encontrado» sin motivo, aviso de archivado e invalidación del proyecto tras un 404, 403 o 422 `PROJECT_ARCHIVED` de una mutación de tareas. Ver [`tasks.md`](tasks.md). |

## Adaptador y DTO

| Operación | Petición | Respuesta |
|---|---|---|
| `list({ page, pageSize })` | `GET /projects?page&pageSize` | `Paginated<Project>`, con los archivados y del más reciente al más antiguo |
| `get(projectId)` | `GET /projects/:projectId` | `Project` |
| `create({ key, name, description? })` | `POST /projects` | `Project` (201) |
| `update(projectId, changes)` | `PATCH /projects/:projectId` con `name` o `description`, o ambos | `Project` |
| `archive(projectId)`, `unarchive(projectId)` | `POST …/archive` y `POST …/unarchive`, sin cuerpo | `Project` (idempotentes) |
| `invite(projectId, { email, role })` | `POST …/invitations` con `{ email, role }` | Nada. El 202 se valida como `{ status: "accepted" }` y se descarta |
| `listInvitations(projectId, { page, pageSize })` | `GET …/invitations?page&pageSize` | `Paginated<ProjectInvitation>`, solo pendientes |
| `cancelInvitation(projectId, invitationId)` | `DELETE …/invitations/:invitationId` | Nada (204) |
| `listMyInvitations({ page, pageSize })` | `GET /invitations?page&pageSize` | `Paginated<MyInvitation>`, sin emails (D-18) |
| `acceptInvitation(invitationId)`, `declineInvitation(invitationId)` | `POST /invitations/:id/accept` y `…/decline`, sin cuerpo | `Project` al aceptar; nada (204) al rechazar |
| `changeMemberRole(projectId, userId, role)` | `PATCH …/members/:userId` con `{ role }` | `Project` |
| `removeMember(projectId, userId)`, `leave(projectId)` | `DELETE …/members/:userId` y `DELETE …/members/me` | Nada (204) |

- **Esquemas de respuesta sin `.strict()`** (D-08). Toleran campos adicionales y no esperan `_id`, `__v` ni campos internos (REQ-Z04). Una respuesta que no los cumple da `AppError` `contract`.
- **Mappers.** `description` vacía, ausente o `null` pasa a `undefined`. El `email` de un miembro solo existe en el dominio si llegó en la respuesta. El backend solo lo envía a un `owner` (SEC-017).
- **Payloads cerrados (REQ-Z03).** Los cuerpos se construyen campo a campo y nunca se reenvía un objeto recibido. `update` solo envía `name` y `description`, aunque el objeto traiga más claves.
- **ID mal formado.** Un `projectId` que no tiene 24 hexadecimales en minúsculas (por ejemplo, `/projects/p1` en la barra de direcciones) no sale a la red. Da el mismo «no encontrado» que un 404, en lugar del 400 de la validación. Además, el ID va con `encodeURIComponent`. Lo mismo con `invitationId` (404 `INVITATION_NOT_FOUND`) y `userId` (404 `MEMBER_NOT_FOUND`): un `userId` como `me` no puede convertir «quitar» en «abandonar».
- **Email invitado.** Solo viaja en el cuerpo de `invite` y vive en el estado del formulario hasta el 202. No se guarda en ningún store persistente ni se registra. El de las invitaciones pendientes del proyecto se pinta en su tabla, solo para el `owner`, y vive en la caché de React Query, que se vacía al cerrar sesión.

## Caché

| Clave | Contenido |
|---|---|
| `['projects','list',{ page, pageSize }]` | Una página del listado. `pageSize` es fijo: 20, el valor por defecto del backend. |
| `['projects','detail',projectId]` | El proyecto. Lo comparten el resumen, los ajustes y, en F7, las tareas. |
| `['projects','invitations',projectId,{ page, pageSize }]` | Invitaciones pendientes del proyecto (solo `owner`). Fuera de `detail`: invalidar el detalle no las arrastra. |
| `['invitations','mine',{ page, pageSize }]` | Mis invitaciones. La página 1 con `pageSize` 100 la comparten `/invitations` y el indicador de `AppLayout`: una sola petición. |

`staleTime` de 30 segundos en todas: al pasar entre resumen, ajustes y tareas no se repite la petición. Se refrescan al recuperar el foco y al montar. Sin intervalo ni tiempo real: el indicador se actualiza con esas reglas y tras aceptar o rechazar (plan-frontend F6, tarea 4). Al cambiar de página, los listados mantienen la anterior hasta que llega la nueva (`keepPreviousData`).

Las mutaciones **no son optimistas**:

| Resultado | Qué se hace |
|---|---|
| Éxito al crear, editar, archivar o desarchivar | El proyecto devuelto se escribe en su detalle con `setQueryData` y se invalidan las listas |
| 404 | Se invalida el detalle: al recargarse, la página muestra «no encontrado» |
| 403 `FORBIDDEN` | Se invalida el detalle, porque el rol puede haber cambiado. La UI muestra la falta de permiso |
| 422 `PROJECT_ARCHIVED` | Se invalidan el detalle y las listas. La UI muestra un toast |
| Otros (400, 409, 422 `QUOTA_EXCEEDED`, 429, red) | No se invalida nada |

En F6:

| Resultado | Qué se hace |
|---|---|
| Invitar o cancelar con éxito | Se invalidan las invitaciones del proyecto. Invitar lo hace siempre igual, exista o no la cuenta |
| Cambiar el rol con éxito | Se escribe el proyecto devuelto y se invalidan las listas. Antes se llama a `onChanged`, que se espera: quien se degrada a sí mismo sale de los ajustes antes de que se pinten como «Sin permiso» |
| Quitar con éxito | Se invalidan el detalle y las listas (el número de miembros) |
| Abandonar con éxito | Se llama a `onLeft` (toast y navegación a `/projects`), se quitan de la caché el detalle y las invitaciones del proyecto y se invalidan las listas. Así la página que sigue montada no vuelve a pedir el proyecto, que daría 404 |
| Aceptar con éxito | Se escribe el proyecto devuelto y se invalidan las listas y mis invitaciones (y con ellas el indicador) |
| Rechazar con éxito | Se invalidan mis invitaciones |
| 404 (también `MEMBER_NOT_FOUND` o `INVITATION_NOT_FOUND` en el proyecto) o 403 | Se invalidan el detalle y las invitaciones del proyecto |
| 404 `INVITATION_NOT_FOUND` al aceptar o rechazar | Se invalidan mis invitaciones: la invitación desaparece |
| 422 al aceptar (`PROJECT_ARCHIVED`, `QUOTA_EXCEEDED`) o `LAST_OWNER` | No se invalida nada: la invitación sigue pendiente, o nada ha cambiado |

## Pantallas

| Ruta | Contenido |
|---|---|
| `/projects` | Tabla con clave, nombre (enlace al resumen), distintivo de archivado, rol del usuario, número de miembros y fecha de alta. Paginación y botón «Nuevo proyecto». |
| `/projects/:projectId` | Resumen (D-34): nombre, clave, descripción y miembros. El email solo aparece si la respuesta lo incluye. Enlace a tareas y, solo para un `owner`, a ajustes. «Abandonar el proyecto» para los dos roles. Sin recuentos. |
| `/projects/:projectId/settings` | Solo `owner`: edición de `name` y `description`, miembros (cambio de rol y quitar), invitar, invitaciones pendientes (cancelar) y archivar o desarchivar. Un `member` ve la falta de permiso con enlace al resumen (D-36) y no se piden las invitaciones del proyecto. |
| `/invitations` | Mis invitaciones pendientes: nombre del proyecto, quién invita, rol y caducidad, como texto, con aceptar y rechazar. Paginada en la URL con `pageSize` 100. |

El indicador de `AppLayout` muestra junto a «Invitaciones» el `meta.total` de `GET /invitations`. Con 0, mientras carga o si falla, no se pinta. El número es un `Badge` con `aria-hidden`, y el enlace se anuncia como «Invitaciones, N invitaciones pendientes».

- **Página en la URL (D-02).** Solo `?page=N`, y la primera página no aparece. La usan el listado de proyectos y `/invitations` (`usePageParam` y `useClampToLastPage`). Las invitaciones pendientes del proyecto paginan en estado local, porque los ajustes tienen varias tablas. Un valor no válido (no entero, menor que 1, mayor que 1000 o con ceros a la izquierda) se trata como 1 y no se envía al backend. Una página fuera de rango, vacía aunque haya proyectos, se sustituye en la URL (`replace`) por la última con datos.
- **Alta.** Se hace en un `Dialog` sobre el listado, porque la tabla de rutas de F3 no tiene `/projects/new`. Tras crear, se navega al resumen del proyecto nuevo. `key` se convierte a mayúsculas mientras se escribe y se valida con `^[A-Z]{2,6}$`. Los dígitos, espacios, acentos y la `ñ` muestran el error en el campo. `key` no se recorta, igual que en el backend. `name` (de 3 a 100) y `description` (hasta 2000) se recortan antes de validar. Una `description` vacía no se envía.
- **Edición.** Se comparan los valores recortados con los del proyecto. Solo se envían los campos que cambian. Si no cambia nada, «Guardar» queda deshabilitado y no hay petición, porque `{}` da 400. Vaciar la descripción envía `""`.
- **Archivar** pide confirmación con un `AlertDialog`. **Desarchivar** no la pide: es reversible y no destruye nada.
- **Descripción** como texto plano (`whitespace-pre-wrap`): conserva los saltos de línea, sin enlaces ni markdown. Los nombres de proyectos, miembros e invitadores se pintan siempre como texto.

### Miembros e invitaciones (FE-F6)

- **Invitar** (solo `owner`, sin archivar): `email` (recortado, hasta 254, formato de email) y `role` (`member` por defecto, también `owner`). Tras el 202 el formulario vuelve a su estado inicial y muestra **siempre el mismo mensaje neutro** en un `role="status"`, exista o no la cuenta y aunque ya sea miembro (SEC-014). El formulario no consulta ni deduce nada del email.
- **Invitaciones pendientes** (solo `owner`, también en un archivado): email, rol y caducidad, con cancelar.
- **Miembros** (solo `owner`): el rol se cambia con un `Select` por fila y se aplica al elegir. «Quitar» no aparece en la fila propia: para salir se usa «Abandonar» en el resumen, que siempre va por `DELETE …/members/me`.
- **Degradarse a sí mismo** pide confirmación. Tras el 200 se muestra un toast y se navega al resumen (`replace`), porque ya no se pueden ver los ajustes.
- **Abandonar** (resumen, los dos roles, también en un archivado): tras el 204 se navega a `/projects` (`replace`) con un toast.
- **Aceptar** muestra un toast con la acción «Abrir proyecto» y se queda en `/invitations`, porque puede haber más. **Rechazar** pide confirmación.

| Acción | Confirmación |
|---|---|
| Quitar miembro, abandonar, cancelar invitación, degradarse a sí mismo, rechazar invitación | Sí, con `AlertDialog` (`ui/components/ConfirmDialog.tsx`) |
| Aceptar, invitar, cambiar el rol de otro | No: se pueden revertir o no destruyen nada |

| Situación | UI |
|---|---|
| 429 al invitar | Mensaje en el formulario con la espera de `Retry-After` (D-40). El email se conserva |
| 422 `QUOTA_EXCEEDED` al invitar | Mensaje en el formulario: cuota de 100 miembros |
| 422 `PROJECT_ARCHIVED`, 403 o 404 al invitar | Toast e invalidación del proyecto: el formulario desaparece o la página cambia |
| 422 `LAST_OWNER` (degradar, quitar o abandonar) | Toast que pide nombrar antes a otro propietario. No cambia nada |
| 404 `MEMBER_NOT_FOUND` | Toast «Esa persona ya no es miembro» y recarga del proyecto |
| 404 `INVITATION_NOT_FOUND` al cancelar | Toast «ya no está pendiente» y recarga de la tabla |
| 404 `INVITATION_NOT_FOUND` al aceptar o rechazar | Toast «ya no está disponible» y la invitación desaparece de la lista |
| 422 `PROJECT_ARCHIVED` o `QUOTA_EXCEEDED` al aceptar | Mensaje junto a la invitación (`role="alert"`), que sigue en la lista |
| 403 tras perder el rol | Toast de falta de permiso; los ajustes pasan a «Sin permiso» |

| Operación en un proyecto archivado (plan-frontend §7.3) | UI |
|---|---|
| Quitar miembros y abandonar | Disponibles |
| Cancelar invitaciones | Disponible |
| Invitar y cambiar roles | Ocultos: los roles se muestran como distintivo |
| Rechazar una invitación | Disponible |
| Aceptar una invitación | Se ofrece (`MyInvitation` no dice si está archivado); el 422 se muestra junto a la invitación |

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

`Dialog` (alta), `AlertDialog` (archivar y las confirmaciones de F6) (`ConfirmDialog`, en `shared/ui` desde FE-F7) y `Select` (rol al invitar y en la tabla de miembros, F6) usan Radix con bloqueo de scroll. Pasan por la solución B + C de FE-F3: `react-remove-scroll-bar` con alias a `shared/ui/scroll-lock`, que aplica estilos por CSSOM. Es el mismo camino que el `AlertDialog` de la baja de cuenta. El `Select` además posiciona su contenido con estilos en línea vía CSSOM (`style` de React, igual que los popovers de Radix ya presentes), no con elementos `<style>`. El toast con acción de «aceptar» es el mismo `Toaster` de sonner (hash fijo de FE-F3). `smoke-csp` solo carga `/login`: la fixture de F8 (`critical-flow`) comprobará estas pantallas.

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
| `application/membershipHooks.test.tsx` | Hooks de F6: consulta compartida del indicador, invalidación al aceptar, rechazar, invitar, cancelar, cambiar el rol, quitar y abandonar, y la de los errores (404, 403, 422, 429) |
| `ui/pages/ProjectMembershipSettings.test.tsx` | Ajustes de F6: mensaje neutro idéntico con cuenta, sin cuenta y ya miembro (texto y estado del formulario); payloads `{ email, role }` y `{ role }`; 400, 422 y 429 al invitar; cancelar; cambio de rol, degradarse, quitar con `LAST_OWNER`, `MEMBER_NOT_FOUND` y 403; una fila por cada operación de la tabla de archivados |
| `ui/pages/LeaveProject.test.tsx` | Abandonar desde el resumen: confirmación, navegación sin volver a pedir el proyecto, `owner` con otro `owner`, `LAST_OWNER` y archivado |
| `ui/pages/InvitationsPage.test.tsx` | `/invitations`: datos sin emails, nombres inertes, aceptar y rechazar con invalidación, 422 con la invitación en la lista, 404 `INVITATION_NOT_FOUND`, rechazar en un archivado y página fuera de rango |
| `app/layouts/AppLayout.test.tsx` | Indicador con 0, con N invitaciones y con error |

El backend falso (`__mocks__/projectsServer.ts`) sigue el orden del real: CSRF, validación, 404, 403 y 422. Solo envía `email` a un `owner`, e invitar responde siempre el mismo 202. El `Select` de Radix necesita en jsdom los stubs de `stubPointerApis()` del arnés. También sirve `GET /auth/csrf` y `GET /auth/me`, para que los tests de páginas usen el cliente HTTP real con el módulo `auth` real (`withAuth` del arnés).
