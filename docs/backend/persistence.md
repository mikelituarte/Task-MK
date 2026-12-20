# Persistencia del backend

MongoDB 8.0.38, instancia única y sin transacciones. El backend usa el driver nativo, sin ORM, con el usuario `app`: solo `find`, `insert`, `update` y `remove` (ver [`mongodb.md`](../infrastructure/mongodb.md)).

**El esquema lo crean solo las migraciones.** El backend nunca crea ni borra colecciones o índices (SEC-024). Una regla de ESLint lo impide en `backend/src/` (ver [`core.md`](core.md)). Reglas de las migraciones: [`conventions.md`](../infrastructure/conventions.md).

## Colecciones

| Colección | Contexto | Contenido |
|---|---|---|
| `users` | `auth` | Cuentas |
| `account_tokens` | `auth` | Tokens de alta (`invite`) y de recuperación (`password_reset`), guardados con SHA-256 |
| `refresh_tokens` | `auth` | Refresh tokens opacos y sus familias |
| `login_attempts` | `auth` | Fallos de login por cuenta (clave HMAC del email) |
| `projects` | `projects` | Proyectos y miembros |
| `project_invitations` | `projects` | Invitaciones |
| `tasks` | `tasks` | Tareas, con borrado lógico (`deletedAt`) |
| `counters` | `tasks` | Secuencia del `code` por proyecto (`_id` = `projectId`, `seq`), con `findOneAndUpdate`, `$inc` y `upsert` (ver [`tasks.md`](tasks.md#contador-de-code-45)). Sobrevive a la purga, así que un `code` no se reutiliza |

`migrate-mongo` usa además la colección `migrations` para registrar las migraciones aplicadas. El backend no la toca.

## Migraciones

En `infrastructure/mongodb/migrations/`, en CommonJS, con `up(db, client)` y `down(db, client)`. Los nombres los genera `migrate-mongo create`.

| Migración | Fichero | Contenido |
|---|---|---|
| M1 | `20261206112917-create-collections-and-indexes.js` | Crea de forma explícita las ocho colecciones y los índices de `raw-backend.md` §8 |
| M2 | `20261206112919-add-proposed-indexes.js` | Índices que `raw/` no enumera: TTL de 90 días de las tareas eliminadas (D-08) y `refresh_tokens.userId` (D-09) |

`down`, solo en desarrollo:

- **M2:** borra sus dos índices.
- **M1:** borra las ocho colecciones, con sus índices y sus datos.

### Índices

| Colección | Índice | Definición | Opciones | Migración |
|---|---|---|---|---|
| `users` | `users_email_unique` | `email` | Único | M1 |
| `account_tokens` | `account_tokens_tokenHash_unique` | `tokenHash` | Único | M1 |
| `account_tokens` | `account_tokens_expiresAt_ttl` | `expiresAt` | TTL de 0 s | M1 |
| `refresh_tokens` | `refresh_tokens_tokenHash_unique` | `tokenHash` | Único | M1 |
| `refresh_tokens` | `refresh_tokens_familyId` | `familyId` | — | M1 |
| `refresh_tokens` | `refresh_tokens_expiresAt_ttl` | `expiresAt` | TTL de 0 s | M1 |
| `refresh_tokens` | `refresh_tokens_userId` | `userId` | — | M2 |
| `login_attempts` | `login_attempts_key_unique` | `key` | Único | M1 |
| `login_attempts` | `login_attempts_expiresAt_ttl` | `expiresAt` | TTL de 0 s | M1 |
| `projects` | `projects_key_unique` | `key` | Único | M1 |
| `projects` | `projects_members_userId` | `members.userId` | Multikey | M1 |
| `project_invitations` | `project_invitations_project_email_pending_unique` | `projectId`, `email` | Único, parcial `status: 'pending'` | M1 |
| `project_invitations` | `project_invitations_email` | `email` | — | M1 |
| `project_invitations` | `project_invitations_expiresAt_ttl` | `expiresAt` | TTL de 0 s | M1 |
| `tasks` | `tasks_project_status` | `projectId`, `status` | Parcial `deletedAt: null` | M1 |
| `tasks` | `tasks_project_assignee` | `projectId`, `assigneeId` | Parcial `deletedAt: null` | M1 |
| `tasks` | `tasks_project_code_unique` | `projectId`, `code` | Único, **no** parcial: incluye las eliminadas | M1 |
| `tasks` | `tasks_text` | `projectId` + texto en `title` y `description` | Parcial `deletedAt: null`, `default_language: 'spanish'` | M1 |
| `tasks` | `tasks_deletedAt_ttl` | `deletedAt` | TTL de 7 776 000 s (90 días), parcial `deletedAt` de tipo fecha | M2 |
| `counters` | — | Solo `_id` | — | M1 |

Consecuencias para los repositorios:

- **Consultas de tareas:** las que deben usar los índices parciales incluyen siempre `deletedAt: null` en el filtro. Por eso `deletedAt` se guarda explícitamente como `null`, y no se omite, en las tareas no eliminadas.
- **Búsqueda de texto:** `$text` exige igualdad en `projectId`, el prefijo de `tasks_text`. Sin él, MongoDB rechaza la consulta.
- **Caducidad:** el monitor TTL actúa cada 60 s, así que toda consulta por caducidad comprueba también `expiresAt` en el filtro.

### Resultado de V-12 (2026-12-06)

Comprobado con MongoDB 8.0.38 en `test/migrations/explain.test.ts`:

- MongoDB acepta `deletedAt: null` como expresión de índice parcial, también en el índice de texto.
- Con `deletedAt: null` en el filtro, el planificador usa los índices parciales:
  - `{ projectId, status, deletedAt: null }` → `IXSCAN` sobre `tasks_project_status`;
  - `{ projectId, assigneeId, deletedAt: null }` → `IXSCAN` sobre `tasks_project_assignee`.
- `{ projectId, deletedAt: null, $text }` usa `tasks_text` (`TEXT_MATCH`).
- La lematización en español funciona: «despliegues» encuentra «despliegue».
- Sin `deletedAt: null`, el planificador no puede usar los índices parciales.

No hace falta cambiar ninguna definición de `raw-backend.md` §8.

### Consultas de `tasks` (BE-F7)

El `explain` de las consultas reales del módulo `tasks` está en `src/modules/tasks/infrastructure/persistence/explain.mongo.test.ts`. Las consultas se construyen con las mismas funciones que usa el repositorio (`listFilter`, `sortStages`, `notDeleted`), sobre 1200 tareas en tres proyectos y con `--noscripting`. Resultado con MongoDB 8.0.38 (2026-12-20):

| Consulta | Plan ganador |
|---|---|
| Listado sin filtros (`-createdAt`, `priority`, `-dueDate`) | `IXSCAN` sobre `tasks_project_status` (prefijo `projectId`) → `FETCH`; en `-createdAt`, `SORT` en memoria |
| Listado por `status` | `IXSCAN` sobre `tasks_project_status` |
| Listado por `assigneeId` | `IXSCAN` sobre `tasks_project_assignee` |
| Listado con `q` (también con `status`) | `IXSCAN` sobre `tasks_text` con el prefijo `projectId` → `FETCH` → `TEXT_MATCH` |
| Conteo del listado (`meta.total`) | `COUNT_SCAN` sobre el índice parcial correspondiente; con `q`, `tasks_text` |
| Guard: tarea por `_id` con `deletedAt: null` | `IXSCAN` sobre `_id_` |
| Guard: pertenencia en `projects` (`_id` y `members.userId`) | `IXSCAN` sobre `_id_` |
| Cuota (`countForQuota`, incluye eliminadas) | `COUNT_SCAN` sobre `tasks_project_code_unique` (no parcial) |

Ninguna hace `COLLSCAN`. El orden no usa índice: se ordena en memoria sobre las coincidencias del proyecto, que la cuota acota a 10 000. En `priority`, `status` y `dueDate`, el `$sort` va después del `$addFields` del rango calculado. Con `$skip` y `$limit` es un *top-k*. En las últimas páginas de un proyecto grande, MongoDB 8 puede apoyarse en disco (`allowDiskUseByDefault`). No se ha añadido ningún índice: M1 y M2 son inmutables y BE-F7 no tiene migraciones.

Junto con el apartado anterior, este resultado cierra plan-infrastructure V-12.

## Arnés de integración

Está en `backend/test/support/` y no necesita Docker:

| Fichero | Función |
|---|---|
| `mongo.ts` | Arranca un `mongod` 8.0.38 temporal con `mongodb-memory-server`, opcionalmente con autenticación o argumentos extra (`--noscripting`), y da una base de datos por fichero de test (`uniqueDatabaseName`, `migratedDatabase`) |
| `migrations.ts` | Carga las migraciones reales con `require` (son CommonJS) y aplica `up(db, client)` en orden de nombre. No depende de `migrate-mongo` |
| `indexes.ts` | Tabla de índices esperada y `indexDifferences(db)`, que compara con `listIndexes` |

Los tests nunca crean índices por su cuenta: la base de datos se prepara con las migraciones reales, de modo que un índice mal definido falla en local.

| Test | Qué comprueba |
|---|---|
| `test/migrations/indexes.test.ts` | Las ocho colecciones. Cada índice con su nombre y opciones, sin otros; la comprobación falla si se elimina un índice o cambia una opción. Claves duplicadas: email, `{ projectId, code }` aunque una tarea esté eliminada, invitaciones `pending` (dos iguales con una no `pending` se admiten), `key` de proyecto y hashes de tokens |
| `test/migrations/explain.test.ts` | V-12 con consultas sintéticas. Las consultas reales de `tasks` están en `src/modules/tasks/infrastructure/persistence/explain.mongo.test.ts` |
| `test/migrations/up-down.test.ts` | Orden de carga. `up` → `down` → `up` de cada migración, y que `down` deshace exactamente su `up` |
| `test/migrations/app-role.test.ts` | REQ-I04 (D-19), con un `mongod` con autenticación y un rol con los privilegios de `taskmkApp` de `init.js`:<br>- `app` inserta, lee, actualiza y borra en las ocho colecciones;<br>- no puede `drop`, `createIndex`, `dropIndex`, `dropDatabase` ni `listIndexes` |

### Verificación con la imagen `migrate` real (2026-12-06)

Contra `mongo:8.0.38`, inicializado con el `init.js` real y ficheros de entorno temporales:

- La imagen `migrate` se ejecutó con `read_only`, `tmpfs` en `/tmp`, `cap_drop: [ALL]`, `no-new-privileges` y las migraciones montadas en solo lectura.
  - `up` aplica M1 y M2 y crea las ocho colecciones con todos sus índices.
  - Los dos `down` revierten M2 y M1; solo queda `migrations` y `status` muestra las dos pendientes.
  - Otro `up` vuelve a aplicarlas, y el `status` final no muestra pendientes.
- Con el usuario `app` real se puede insertar en las ocho colecciones, y `drop`, `createIndex` y `dropDatabase` fallan con `Unauthorized`.

## Nuevas migraciones

1. Generar el fichero con `migrate-mongo create <descripcion>`, con el uid del usuario (ver [`stack.md`](../infrastructure/stack.md)).
2. Escribir `up` y `down`; `down` deshace exactamente lo que hace `up`.
3. Actualizar `EXPECTED_INDEXES` en `test/support/indexes.ts` y la tabla de este documento.
4. Probar en local `up` → `down` → `up` con la imagen `migrate`.

Una migración fusionada no se modifica: para corregirla, se escribe otra.
