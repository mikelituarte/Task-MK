# Proyectos

Módulo `projects`: alta, listado, detalle, edición, archivado y desarchivado (BE-F5), e invitaciones y miembros (BE-F6). Código en `backend/src/modules/projects/`. Contrato HTTP en [`openapi.yaml`](openapi.yaml).

## Estructura

| Capa | Contenido |
|---|---|
| `domain` | `Project`, `ProjectMember` y `ProjectInvitation`, constantes (`key`, longitudes, cuotas, caducidad), errores y puertos `ProjectRepository`, `InvitationRepository` y `UserDirectory` |
| `application` | `ProjectAccessGuard`, `ProjectPresenter` y los casos de uso `CreateProject`, `ListProjects`, `GetProject`, `UpdateProject`, `ArchiveProject`, `UnarchiveProject`, `InviteMember`, `ListProjectInvitations`, `CancelInvitation`, `ListMyInvitations`, `AcceptInvitation`, `DeclineInvitation`, `ChangeMemberRole`, `RemoveMember` y `LeaveProject` |
| `infrastructure/persistence` | `MongoProjectRepository`, `MongoInvitationRepository` y los fakes `InMemoryProjectRepository`, `InMemoryInvitationRepository` e `InMemoryUserDirectory` |
| `infrastructure/http` | Rutas del manifiesto (`projectRoutes.ts` y `membershipRoutes.ts`), esquemas Zod de entrada y de respuesta, y los DTO |
| `index.ts` | Composición del módulo |

`src/composition.ts` compone los módulos de la API para `main.ts` y para el arnés de tests. El puerto `UserDirectory` se define en `projects` y se implementa con `createUserLookup` de `auth`, sobre su repositorio de usuarios. Expone solo `findByIds` (lote de `id`, `name` y `email`) y `findIdByEmail` (solo el ID, para detectar «ya miembro»). Nunca expone `passwordHash` ni campos de estado. `normalizeEmail` está en `shared/domain/email.ts`, así que `auth` y `projects` normalizan igual.

En sentido contrario, `projects/index.ts` exporta `createProjectMembershipLookup(db)`, que implementa el puerto `ProjectMembershipChecker` de `tasks` sobre `MongoProjectRepository.findForMember`: rol, `archived` y `key` del proyecto **para un usuario dado**, sin leer nunca un proyecto sin actor (ver [`tasks.md`](tasks.md)).

Ningún módulo importa el interior de otro: el cruce se hace solo a través de los `index.ts` (plan-backend §3.3, reglas 5 y 6).

## Barrera contra BOLA

`ProjectAccessGuard.loadForMember(projectId, userId)` es la única vía para cargar un proyecto por ID. Consulta `_id` y `members.userId` en el **mismo filtro**. Un proyecto inexistente y uno ajeno dan el mismo `ProjectNotFoundError`, y por tanto el mismo 404 `PROJECT_NOT_FOUND`: mismo código, mensaje y `details`. Solo cambia `requestId`.

`ProjectRepository` no tiene ningún método que lea un proyecto por ID sin actor. Hay dos casos que lo parecen, pero están acotados:

- `joinFromInvitation` solo se llama con el `projectId` de una invitación vigente del propio actor, y solo devuelve el proyecto si el actor ya es miembro.
- `InvitationRepository.listOpenForInvitee` lee los nombres de proyecto con los `projectId` de las invitaciones del email del actor, nunca con IDs que pase el llamante.

Las escrituras repiten las condiciones en su filtro (`members` con `$elemMatch` de `userId` y `role: 'owner'`, y `archived`). Así, una carrera entre la comprobación y la escritura no edita un proyecto recién archivado ni a manos de un `owner` recién degradado.

Orden fijo dentro del caso de uso (§3.7):

1. pertenencia (404);
2. rol (403 `FORBIDDEN`, con evento `abuse.forbidden`);
3. archivado o regla de negocio (422).

Un ID con formato distinto de 24 hexadecimales en minúsculas da 400 en la validación, antes del guard.

`createdBy` es inmutable y no da permisos: los permisos salen solo de `members[].role` (SEC-018).

## Reglas

| Punto | Regla |
|---|---|
| `key` | `^[A-Z]{2,6}$`, única global e inmutable. No se recorta ni se convierte: minúsculas o espacios dan 400. Duplicada: 409 `PROJECT_KEY_TAKEN`, a partir del error del índice `projects_key_unique`, sin consulta previa |
| `name` | De 3 a 100 caracteres después de recortar los espacios de los extremos |
| `description` | Hasta 2000 caracteres después de recortar. Siempre string en la respuesta, vacío si no se indicó (D-17). `""` la vacía |
| `PATCH` | Solo `name` y `description`, al menos uno. Cualquier otra clave o `{}` da 400 (REQ-Z03). Repetir los valores actuales guarda igualmente y cambia `updatedAt` |
| Archivar y desarchivar | Solo `owner`; 200 con el proyecto. Idempotentes (D-10): si el estado ya era el pedido, no cambia `updatedAt` ni se emite el evento |
| Listado | Solo los proyectos del actor, incluidos los archivados. Orden `createdAt` descendente con `_id` descendente de desempate. `page` de 1 a 1000 (por defecto 1), `pageSize` de 1 a 100 (por defecto 20), con `meta.total` |

### Cuota de 50 proyectos (D-25)

La cuota cuenta las pertenencias del usuario, no solo los proyectos que ha creado, y se comprueba solo al crear. Sin transacciones, `CreateProject` hace lo siguiente:

1. Cuenta las pertenencias. Con 50 o más, responde 422 `QUOTA_EXCEEDED` sin escribir.
2. Inserta el proyecto.
3. Vuelve a contar. Si hay más de 50, borra el proyecto recién creado (solo si `createdBy` coincide) y responde 422.

Nunca quedan más de 50 pertenencias en reposo. Entre los proyectos conservados, el último en contar ya veía a todos los demás. Con altas simultáneas pueden rechazarse más de las necesarias: es un fallo seguro. Si el borrado de compensación falla, el desborde máximo es de uno, el riesgo que D-25 ya acepta.

## Invitaciones (BE-F6)

Las invitaciones no envían correo: el invitado las ve en `GET /invitations` si tiene cuenta con ese email. Una invitación no da acceso: el proyecto no cambia hasta que se acepta.

| Punto | Regla |
|---|---|
| Documento | `projectId`, `email` (normalizado), `role`, `invitedBy`, `status` (`pending`, `accepted`, `declined` o `cancelled`) y `expiresAt` (14 días). No tiene campos opcionales. Las aceptadas, rechazadas y canceladas se conservan hasta que el TTL las borra |
| Vigente | `status: 'pending'` y `expiresAt > now` **en el filtro**, porque el TTL borra con retraso (§4.1) |
| Invitar | Solo `owner`. Orden: 404 → 403 → archivado (422) → cuota de 100 miembros (422; las pendientes no cuentan, D-25). Se puede invitar como `owner` o como `member` |
| Respuesta neutra | Siempre 202 con `{ "status": "accepted" }`: con cuenta, sin cuenta y ya miembro (D-42). Los tres casos leen el proyecto y hacen una consulta a `users`. Con cuenta y sin ella, además, el mismo `upsert`. Ya miembro no crea nada ni emite evento: esa diferencia solo revela una pertenencia que el `owner` ya ve en el proyecto |
| `upsert` | Un único `findOneAndUpdate` sobre la invitación `pending` de (`projectId`, `email`). Renueva `role`, `invitedBy` y `expiresAt` y **mantiene el `id`**, también si había caducado y aún no se ha borrado. Una colisión del índice único parcial se reintenta una vez. Reinvitar emite de nuevo `project.invitation.created` con `renewed: true` |
| Listado del proyecto | Solo `owner`. Solo las vigentes, sin histórico: el único índice por proyecto es parcial `pending`. Orden `expiresAt` y `_id` descendentes |
| Cancelar | Solo `owner`, también en archivados (D-10). La invitación se busca con su `_id` y el `projectId` del proyecto cargado, en el mismo filtro. Una invitación no vigente, de otro proyecto o ya cancelada da 404 `INVITATION_NOT_FOUND` |
| Mis invitaciones | Vigentes para el email de la cuenta del actor, que sale de `UserDirectory` y nunca del body ni de la query. Incluye las de proyectos archivados. Orden `expiresAt` y `_id` descendentes. Nombres por lote: una consulta a `projects`, acotada a esos `projectId`, y una a `UserDirectory` para `invitedByName` |
| Aceptar | Ver abajo. Otro usuario, invitación no vigente o inexistente: el mismo 404 `INVITATION_NOT_FOUND` |
| Rechazar | 204, también en archivados (D-10). Mismas reglas de 404 que aceptar |

### Aceptar (§4.5)

1. `findOneAndUpdate` condicional sobre `projects`, con `$push`. El filtro exige que el proyecto no esté archivado, que el usuario aún no esté y que haya menos de 100 miembros (`$expr` con `$size`).
2. Marcar la invitación como `accepted`, con el filtro de vigencia y el email.

Si el paso 1 no casa, se relee el proyecto solo para dar la causa:

- archivado: 422 `PROJECT_ARCHIVED`;
- cuota: 422 `QUOTA_EXCEEDED`;
- ya miembro: es la repetición tras un fallo del paso 2. Se completa el paso 2 sin duplicar al miembro.

En los dos 422 la invitación sigue `pending`. Con aceptaciones simultáneas, solo una emite `project.invitation.accepted`. La cuota de 50 proyectos no se comprueba al aceptar (D-25).

Responde 200 con el `Project`. Los `email` de los miembros solo aparecen si la invitación era como `owner`.

## Miembros (BE-F6)

**Último `owner`.** Cambiar el rol, quitar y abandonar son un único `updateOne` condicional. El filtro exige:

- que el actor siga siendo `owner` (salvo al abandonar);
- si el objetivo es `owner`, que haya más de uno, con `$expr` sobre `$filter` y `$size`. No usa JavaScript de servidor, así que es compatible con `--noscripting`.

Si no afecta a ningún documento, el caso de uso relee con el actor para dar la causa. Si una carrera ya resuelta lo explica, reintenta, como máximo tres veces.

| Operación | Orden y reglas |
|---|---|
| `PATCH …/members/:userId` | Solo `owner`. 404 `PROJECT_NOT_FOUND` → 403 → 404 `MEMBER_NOT_FOUND` → 422 `PROJECT_ARCHIVED` → mismo rol (200 sin cambios ni evento) → 422 `LAST_OWNER`. Un `owner` puede degradarse a sí mismo si hay otro. 200 con el `Project` |
| `DELETE …/members/:userId` | Solo `owner`, también en archivados. 404 → 403 → 404 `MEMBER_NOT_FOUND` → 422 `LAST_OWNER`. Con el propio `userId`, después de comprobar el rol, equivale a abandonar (`project.member.left`). 204 |
| `DELETE …/members/me` | Cualquier miembro, también en archivados. 404 → 422 `LAST_OWNER`. Se registra antes de `/members/:userId`. 204 |

Las altas, bajas y cambios de rol actualizan `updatedAt` del proyecto.

## DTO

El mapper escribe cada campo de forma explícita. Nunca copia el documento, así que no salen `_id`, `__v` ni campos internos.

- `Project`: `id`, `key`, `name`, `description`, `createdBy`, `members[]`, `archived`, `createdAt`, `updatedAt`.
  - `members[]`: `userId`, `name` y `role`, en el orden del array. `email` **solo si el actor es `owner`** de ese proyecto. Con un `member`, la clave no existe en la respuesta.
  - Los miembros se resuelven **por lote**: una sola consulta a `UserDirectory` por petición, también en el listado. Un usuario que el directorio no encuentra sale como `Usuario eliminado`, sin `email`.
- `ProjectInvitation` (solo para `owner`): `id`, `projectId`, `email`, `role`, `status`, `invitedBy`, `expiresAt`.
- `MyInvitation` (`plan-frontend` D-18): `id`, `projectId`, `projectName`, `role`, `invitedByName`, `expiresAt`. Sin emails.
- El 202 de invitar: `{ "status": "accepted" }`, siempre el mismo.

## Límites y eventos

Todas las rutas usan el límite general con sesión: 300 peticiones/min por usuario, de ellas 60 mutaciones. Las mutaciones exigen CSRF de sesión.

`POST …/invitations` tiene además el límite `invitations`: 20 peticiones/hora **por usuario**, no por IP. Lo crea `src/composition.ts`. Va después de autenticación y CSRF, así que cuenta toda petición con sesión y CSRF válidos, también las que acaban en 4xx.

| Evento | Cuándo | `details` |
|---|---|---|
| `project.archived` | El proyecto pasa a archivado | `projectId` |
| `project.unarchived` | El proyecto deja de estar archivado | `projectId` |
| `project.invitation.created` | Se crea o se renueva una invitación | `projectId`, `invitationId`, `role`, `renewed` |
| `project.invitation.cancelled` | Un `owner` cancela una invitación | `projectId`, `invitationId` |
| `project.invitation.accepted` | El invitado acepta (una sola vez) | `projectId`, `invitationId`, `role` |
| `project.invitation.declined` | El invitado rechaza | `projectId`, `invitationId` |
| `project.member.role_changed` | Cambia el rol de un miembro | `projectId`, `targetUserId`, `role` |
| `project.member.removed` | Un `owner` quita a otro miembro | `projectId`, `targetUserId` |
| `project.member.left` | Un miembro abandona, también con su propio ID en `DELETE …/members/:userId` | `projectId` |
| `abuse.forbidden` | Un `member` intenta una operación de `owner` (403) | `projectId` |

Además de los campos comunes (`event`, `userId`, `ip`, `requestId`, `result`), nunca registran el email invitado ni el nombre o la descripción del proyecto.

## Tests

| Fichero | Qué cubre |
|---|---|
| `src/modules/projects/application/useCases.test.ts` | Casos de uso de BE-F5 con fakes: owner único, 409, cuota y su compensación, orden 404 → 403 → 422, carrera con archivado, idempotencia y eventos, presentador por lote y regla del `email` |
| `src/modules/projects/application/membershipUseCases.test.ts` | Casos de uso de BE-F6 con fakes: invitación neutra (mismo número de consultas al directorio), renovación con el mismo `id`, orden de errores, listados, cancelar, aceptar y rechazar (404, 422 con la invitación pendiente, fallo simulado del paso 2), cambio de rol, quitar y abandonar con último `owner` |
| `src/modules/projects/infrastructure/persistence/mongo.test.ts` | Contra `mongod`: índice único de `key`, filtro del guard, planes de consulta (guard por `_id_` o `projects_members_userId`, nunca `COLLSCAN`; listado por `projects_members_userId`), paginación estable con `createdAt` empatados, escrituras condicionales y cuota con 10 altas simultáneas, repetida 5 veces |
| `src/modules/projects/infrastructure/persistence/membership.mongo.test.ts` | Contra `mongod` arrancado con `--noscripting`: forma del documento, invitaciones simultáneas al mismo email, filtros de vigencia, cancelar dentro del proyecto, planes de consulta sin `COLLSCAN`, cuota atómica (99 miembros y 6 aceptaciones simultáneas), REQ-Z05 (degradaciones mutuas, expulsiones mutuas, degradar y abandonar a la vez), aceptar en paralelo y fallo del paso 2. Cada prueba de concurrencia se repite 8 veces |
| `test/api/projects.test.ts` | Rutas de BE-F5: 401, 404 con el mismo cuerpo que un ID inexistente, 400 por ID mal formado, 403 sin CSRF o sin rol, 400 con body y query inválidos (incluidas claves con `$` o `.`), camino feliz validado con los esquemas Zod de respuesta, `email` solo para `owner`, cuota inyectada, 422 en archivado y eventos |
| `test/api/membership.test.ts` | Rutas de BE-F6: 401, 404 con el mismo cuerpo que un ID inexistente, 403 sin CSRF o sin rol, 400 (roles fuera de lista, claves con `$` o `.`, IDs mal formados), camino feliz validado con Zod. Además: respuesta neutra, una invitación no da acceso, tabla de archivados (REQ-Z06), límite de invitaciones con el valor real y eventos sin email |
| `test/api/matrix.test.ts` | Columnas `anonymous`, `user`, `invitee`, `outsider`, `member`, `owner` y `coOwner` para las quince rutas de proyectos. Desde BE-F7, `outsider` es miembro de otro proyecto con sus propias tareas |

El planificador de MongoDB 8.0.38 elige `_id_` para la consulta del guard, porque `_id` es único y más selectivo. El test acepta `_id_` o `projects_members_userId` y prohíbe `COLLSCAN`. El listado sí usa `projects_members_userId`.

Los tests de BE-F6 unen a los miembros por el flujo real con `joinProject` (`test/support/projects.ts`): el `owner` invita, el invitado encuentra la invitación en `GET /invitations` y la acepta. Los tests de BE-F5 y la matriz siguen usando `addMember` e `insertInvitation`, que escriben directamente en `mongod`, porque no prueban la entrada al proyecto.

**Respuesta neutra y cabeceras.** El test compara estado, cuerpo y todas las cabeceras salvo `X-Request-Id` y `Date`. Usa un `owner` distinto por caso para que los contadores de límite coincidan. Normaliza dos parámetros de `RateLimit` y `RateLimit-Policy` que dependen del actor y del reloj, no del email:

- `pk`: hash de la clave del límite, que es el ID del actor;
- `t`: segundos hasta que se reinicia su ventana.
