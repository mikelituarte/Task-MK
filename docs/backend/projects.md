# Proyectos

Módulo `projects`, parte de proyectos (BE-F5): alta, listado, detalle, edición, archivado y desarchivado. Las invitaciones y los miembros llegan en BE-F6. Código en `backend/src/modules/projects/`. Contrato HTTP en [`openapi.yaml`](openapi.yaml).

## Estructura

| Capa | Contenido |
|---|---|
| `domain` | `Project` y `ProjectMember`, constantes (`key`, longitudes, cuota), errores y puertos `ProjectRepository` y `UserDirectory` |
| `application` | `ProjectAccessGuard`, `ProjectPresenter` y los casos de uso `CreateProject`, `ListProjects`, `GetProject`, `UpdateProject`, `ArchiveProject` y `UnarchiveProject` |
| `infrastructure/persistence` | `MongoProjectRepository`, fakes `InMemoryProjectRepository` e `InMemoryUserDirectory` |
| `infrastructure/http` | Rutas del manifiesto, esquemas Zod de entrada y de respuesta, y el DTO |
| `index.ts` | Composición del módulo |

`src/composition.ts` compone los módulos de la API para `main.ts` y para el arnés de tests. El puerto `UserDirectory` se define en `projects` y se implementa con `createUserLookup` de `auth`, sobre su repositorio de usuarios. Ningún módulo importa el interior de otro: el cruce se hace solo a través de los `index.ts` (plan-backend §3.3, reglas 5 y 6).

## Barrera contra BOLA

`ProjectAccessGuard.loadForMember(projectId, userId)` es la única vía para cargar un proyecto por ID. Consulta `_id` y `members.userId` en el **mismo filtro**. Un proyecto inexistente y uno ajeno dan el mismo `ProjectNotFoundError`, y por tanto el mismo 404 `PROJECT_NOT_FOUND`: mismo código, mensaje y `details`. Solo cambia `requestId`.

`ProjectRepository` no tiene ningún método que lea un proyecto por ID sin actor. Las escrituras repiten las condiciones en su filtro (`members` con `$elemMatch` de `userId` y `role: 'owner'`, y `archived`). Así, una carrera entre la comprobación y la escritura no edita un proyecto recién archivado ni a manos de un `owner` recién degradado.

Orden fijo dentro del caso de uso (§3.7):

1. pertenencia (404);
2. rol (403 `FORBIDDEN`, con evento `abuse.forbidden`);
3. archivado (422 `PROJECT_ARCHIVED`).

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

## DTO `Project`

El mapper escribe cada campo de forma explícita. Nunca copia el documento, así que no salen `_id`, `__v` ni campos internos.

- `id`, `key`, `name`, `description`, `createdBy`, `members[]`, `archived`, `createdAt`, `updatedAt`.
- `members[]`: `userId`, `name` y `role`, en el orden del array. `email` **solo si el actor es `owner`** de ese proyecto. Con un `member`, la clave no existe en la respuesta.
- Los miembros se resuelven **por lote**: una sola consulta a `UserDirectory` por petición, también en el listado. Un usuario que el directorio no encuentra sale como `Usuario eliminado`, sin `email`.

## Límites y eventos

Las seis rutas usan el límite general con sesión: 300 peticiones/min por usuario, de ellas 60 mutaciones. Las mutaciones exigen CSRF de sesión.

| Evento | Cuándo | `details` |
|---|---|---|
| `project.archived` | El proyecto pasa a archivado | `projectId` |
| `project.unarchived` | El proyecto deja de estar archivado | `projectId` |
| `abuse.forbidden` | Un `member` intenta una operación de `owner` (403) | `projectId` |

Además de los campos comunes (`event`, `userId`, `ip`, `requestId`, `result`), nunca registran el nombre ni la descripción del proyecto.

## Tests

| Fichero | Qué cubre |
|---|---|
| `src/modules/projects/application/useCases.test.ts` | Casos de uso con fakes: owner único, 409, cuota y su compensación, orden 404 → 403 → 422, carrera con archivado, idempotencia y eventos, presentador por lote y regla del `email` |
| `src/modules/projects/infrastructure/persistence/mongo.test.ts` | Contra `mongod`: índice único de `key`, filtro del guard, planes de consulta (guard por `_id_` o `projects_members_userId`, nunca `COLLSCAN`; listado por `projects_members_userId`), paginación estable con `createdAt` empatados, escrituras condicionales y cuota con 10 altas simultáneas, repetida 5 veces |
| `test/api/projects.test.ts` | Por ruta: 401, 404 con el mismo cuerpo que un ID inexistente, 400 por ID mal formado, 403 sin CSRF o sin rol, 400 con body y query inválidos (incluidas claves con `$` o `.`), camino feliz validado con los esquemas Zod de respuesta, `email` solo para `owner`, cuota inyectada, 422 en archivado y eventos |
| `test/api/matrix.test.ts` | Columnas `anonymous`, `user`, `outsider`, `member` y `owner` para las seis rutas |

El planificador de MongoDB 8.0.38 elige `_id_` para la consulta del guard, porque `_id` es único y más selectivo. El test acepta `_id_` o `projects_members_userId` y prohíbe `COLLSCAN`. El listado sí usa `projects_members_userId`.

Sin BE-F6 no hay invitaciones. Los escenarios `member` insertan la pertenencia directamente en `mongod` con `addMember` (`test/support/projects.ts`). No existe ninguna ruta ni caso de uso de producción para eso.
