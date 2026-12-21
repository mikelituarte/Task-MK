// Backend falso del módulo tasks para los tests (plan-frontend §6.1 y §6.2), según openapi.yaml y
// docs/backend/tasks.md (BE-F7).
//
// - Orden del backend: autenticación → CSRF (mutaciones) → validación (400) → pertenencia (404) →
//   rol (403, solo eliminar) → archivado (422) → regla de negocio (422).
// - El listado valida la query como el backend: una clave desconocida, un valor fuera de su lista o
//   un parámetro repetido dan 400. Así un test detecta cualquier valor que la UI no descarte.
// - `PATCH` admite solo la lista cerrada y al menos un campo; `assigneeId` se comprueba solo si cambia
//   (D-34). El mismo estado responde 200 sin cambiar `updatedAt`.
// - Sirve también `GET /auth/csrf`, `GET /auth/me` (el actor) y `GET /projects/:projectId` (con
//   `email` de los miembros solo para un `owner`), que usan `auth` y `projects` en los tests de páginas.
// - Guarda cada petición (ruta, método, URL y cuerpo) y admite `override` por ruta.
// Todos los valores son fijos de test, sin significado.
import { http, HttpResponse, type HttpHandler } from 'msw';

export const API = '*/api/v1';

export interface TestUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

export const OWNER: TestUser = { id: 'aaaaaaaaaaaaaaaaaaaaaaaa', name: 'Ana Pérez', email: 'ana@example.com' };
export const MEMBER: TestUser = { id: 'bbbbbbbbbbbbbbbbbbbbbbbb', name: 'Bruno Gil', email: 'bruno@example.com' };
// Miembro autor de la tarea de ejemplo.
export const AUTHOR: TestUser = { id: 'cccccccccccccccccccccccc', name: 'Carla Ruiz', email: 'carla@example.com' };
// Ya no es miembro (D-19): solo aparece como `assigneeId` o `reporterId`.
export const FORMER_ID = 'eeeeeeeeeeeeeeeeeeeeeeee';

export const PROJECT_ID = '0123456789abcdef01234567';
export const OTHER_PROJECT_ID = '0123456789abcdef0123abcd';
export const TASK_ID = '5555555555555555555555aa';
export const UNKNOWN_ID = 'ffffffffffffffffffffffff';

export const STATUSES = ['todo', 'in_progress', 'in_review', 'done', 'blocked'] as const;
const PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
const TYPES = ['feature', 'bug', 'chore', 'spike'] as const;
const SORT_FIELDS = ['createdAt', 'updatedAt', 'dueDate', 'priority', 'status'] as const;

export interface StoredProject {
  id: string;
  key: string;
  name: string;
  members: { user: TestUser; role: 'owner' | 'member' }[];
  archived: boolean;
}

export function makeProject(overrides: Partial<StoredProject> = {}): StoredProject {
  return {
    id: PROJECT_ID,
    key: 'WEB',
    name: 'Web corporativa',
    members: [
      { user: OWNER, role: 'owner' },
      { user: MEMBER, role: 'member' },
      { user: AUTHOR, role: 'member' },
    ],
    archived: false,
    ...overrides,
  };
}

export interface StoredTask {
  id: string;
  projectId: string;
  code: string;
  title: string;
  description: string;
  status: (typeof STATUSES)[number];
  priority: (typeof PRIORITIES)[number];
  type: (typeof TYPES)[number];
  assigneeId: string | null;
  reporterId: string;
  dueDate: string | null;
  estimate: number | null;
  createdAt: string;
  updatedAt: string;
}

export function makeTask(overrides: Partial<StoredTask> = {}): StoredTask {
  return {
    id: TASK_ID,
    projectId: PROJECT_ID,
    code: 'WEB-1',
    title: 'Revisar el formulario de alta',
    description: 'Primera línea.\nSegunda línea.',
    status: 'todo',
    priority: 'medium',
    type: 'feature',
    assigneeId: MEMBER.id,
    reporterId: AUTHOR.id,
    dueDate: '2027-03-01T00:00:00.000Z',
    estimate: 3,
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

// Tarea `n` del proyecto, con ID, código y fecha de alta propios (más reciente cuanto mayor `n`).
export function numberedTask(n: number, overrides: Partial<StoredTask> = {}): StoredTask {
  const suffix = n.toString(16).padStart(6, '0');
  return makeTask({
    id: `${'6'.repeat(18)}${suffix}`,
    code: `WEB-${n}`,
    title: `Tarea número ${n}`,
    description: '',
    createdAt: new Date(Date.UTC(2026, 10, 1) + n * 60_000).toISOString(),
    ...overrides,
  });
}

const ROUTES = ['csrf', 'me', 'project', 'list', 'create', 'get', 'update', 'status', 'remove'] as const;
export type TaskRoute = (typeof ROUTES)[number];

export interface RecordedRequest {
  readonly route: TaskRoute;
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

export interface TasksServerState {
  actor: TestUser;
  projects: StoredProject[];
  tasks: StoredTask[];
  calls: Record<TaskRoute, number>;
  requests: RecordedRequest[];
  // Responde 422 `QUOTA_EXCEEDED` al crear.
  quotaReached: boolean;
  csrfCookie: string | null;
  override: Partial<Record<TaskRoute, () => Response | Promise<Response>>>;
}

const REQUEST_ID = '00000000-0000-4000-8000-000000000007';
export const NOW = '2026-12-21T12:00:00.000Z';

export function errorResponse(
  status: number,
  code: string,
  options: { details?: { field: string; message: string }[] } = {},
): Response {
  return HttpResponse.json(
    {
      error: { code, message: `Mensaje del backend (${code})`, details: options.details ?? [], requestId: REQUEST_ID },
    },
    { status },
  );
}

export const validation = (field: string) =>
  errorResponse(400, 'VALIDATION_ERROR', { details: [{ field, message: `Mensaje del backend (${field})` }] });

const isId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{24}$/u.test(value);
const includes = (list: readonly string[], value: unknown) => typeof value === 'string' && list.includes(value);

const LIST_KEYS = new Set(['status', 'priority', 'type', 'assigneeId', 'q', 'sort', 'page', 'pageSize']);
const EDITABLE = new Set(['title', 'description', 'priority', 'type', 'assigneeId', 'dueDate', 'estimate']);
const CREATABLE = new Set([...EDITABLE]);

// Valida un campo editable; devuelve el nombre del campo inválido o `null`.
function invalidField(key: string, value: unknown): string | null {
  const ok = (() => {
    switch (key) {
      case 'title':
        return typeof value === 'string' && value.trim().length >= 3 && value.trim().length <= 200;
      case 'description':
        return typeof value === 'string' && value.trim().length <= 10_000;
      case 'priority':
        return includes(PRIORITIES, value);
      case 'type':
        return includes(TYPES, value);
      case 'assigneeId':
        return value === null || isId(value);
      case 'dueDate':
        return (
          value === null ||
          (typeof value === 'string' &&
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/u.test(value) &&
            value >= '2000-01-01' &&
            value < '2100-01-01')
        );
      case 'estimate':
        return value === null || (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000);
      default:
        return false;
    }
  })();
  return ok ? null : key;
}

export function serializeTask(task: StoredTask) {
  return { ...task };
}

export function createTasksServer(initial: Partial<Omit<TasksServerState, 'calls' | 'requests' | 'csrfCookie'>> = {}) {
  const state: TasksServerState = {
    actor: OWNER,
    projects: [makeProject()],
    tasks: [makeTask()],
    calls: Object.fromEntries(ROUTES.map((name) => [name, 0])) as Record<TaskRoute, number>,
    requests: [],
    quotaReached: false,
    csrfCookie: null,
    override: {},
    ...initial,
  };
  let created = 0;

  const record = async (route: TaskRoute, request: Request) => {
    state.calls[route] += 1;
    const text = await request.clone().text();
    state.requests.push({
      route,
      method: request.method,
      url: request.url,
      body: text === '' ? undefined : (JSON.parse(text) as unknown),
    });
  };

  type Params = Readonly<Record<string, string | readonly string[] | undefined>>;
  type Handler = (request: Request, params: Params) => Response | Promise<Response>;
  const route =
    (name: TaskRoute, csrf: boolean, handler: Handler) =>
    async ({ request, params }: { request: Request; params: Params }) => {
      await record(name, request);
      const override = state.override[name];
      if (override) {
        return override();
      }
      if (csrf && (state.csrfCookie === null || request.headers.get('X-CSRF-Token') !== state.csrfCookie)) {
        return errorResponse(403, 'CSRF_INVALID');
      }
      return handler(request, params);
    };

  const roleIn = (project: StoredProject) => project.members.find((member) => member.user.id === state.actor.id)?.role;

  const loadProject = (id: unknown): StoredProject | Response => {
    if (!isId(id)) {
      return validation('params.projectId');
    }
    const project = state.projects.find((candidate) => candidate.id === id);
    if (!project || roleIn(project) === undefined) {
      return errorResponse(404, 'PROJECT_NOT_FOUND');
    }
    return project;
  };

  // Guard de BE-F7: inexistente, eliminada o de un proyecto ajeno dan el mismo 404.
  const loadTask = (id: unknown): { task: StoredTask; project: StoredProject } | Response => {
    if (!isId(id)) {
      return validation('params.taskId');
    }
    const task = state.tasks.find((candidate) => candidate.id === id);
    const project = task ? state.projects.find((candidate) => candidate.id === task.projectId) : undefined;
    if (!task || !project || roleIn(project) === undefined) {
      return errorResponse(404, 'TASK_NOT_FOUND');
    }
    return { task, project };
  };

  const isMember = (project: StoredProject, userId: unknown) =>
    project.members.some((member) => member.user.id === userId);

  const readBody = async (request: Request): Promise<Record<string, unknown> | null> => {
    const body = (await request.clone().json()) as unknown;
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  };

  const rank = (list: readonly string[], value: string) => list.indexOf(value);

  function sortTasks(tasks: StoredTask[], sort: string): StoredTask[] {
    const desc = sort.startsWith('-');
    const field = (desc ? sort.slice(1) : sort) as (typeof SORT_FIELDS)[number];
    const dir = desc ? -1 : 1;
    return [...tasks].sort((a, b) => {
      if (field === 'dueDate' && (a.dueDate === null) !== (b.dueDate === null)) {
        // Sin fecha, siempre al final.
        return a.dueDate === null ? 1 : -1;
      }
      let compare = 0;
      if (field === 'priority') {
        compare = rank(PRIORITIES, a.priority) - rank(PRIORITIES, b.priority);
      } else if (field === 'status') {
        compare = rank(STATUSES, a.status) - rank(STATUSES, b.status);
      } else {
        compare = (a[field] ?? '').localeCompare(b[field] ?? '');
      }
      return dir * (compare || a.id.localeCompare(b.id));
    });
  }

  const handlers: HttpHandler[] = [
    http.get(
      `${API}/auth/csrf`,
      route('csrf', false, () => {
        state.csrfCookie = `csrf-tasks-${state.calls.csrf}`;
        return HttpResponse.json({ csrfToken: state.csrfCookie });
      }),
    ),
    http.get(
      `${API}/auth/me`,
      route('me', false, () => HttpResponse.json(state.actor)),
    ),
    http.get(
      `${API}/projects/:projectId`,
      route('project', false, (_request, params) => {
        const project = loadProject(params['projectId']);
        if (project instanceof Response) {
          return project;
        }
        const owner = roleIn(project) === 'owner';
        return HttpResponse.json({
          id: project.id,
          key: project.key,
          name: project.name,
          description: '',
          createdBy: OWNER.id,
          members: project.members.map(({ user, role }) =>
            owner
              ? { userId: user.id, name: user.name, role, email: user.email }
              : { userId: user.id, name: user.name, role },
          ),
          archived: project.archived,
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
        });
      }),
    ),
    http.get(
      `${API}/projects/:projectId/tasks`,
      route('list', false, (request, params) => {
        const url = new URL(request.url);
        const single = new Map<string, string>();
        for (const key of new Set(url.searchParams.keys())) {
          const values = url.searchParams.getAll(key);
          if (!LIST_KEYS.has(key) || values.length !== 1) {
            return validation(`query.${key}`);
          }
          single.set(key, values[0] ?? '');
        }
        const status = single.get('status');
        const priority = single.get('priority');
        const type = single.get('type');
        const assigneeId = single.get('assigneeId');
        const q = single.get('q');
        const sort = single.get('sort') ?? '-createdAt';
        const page = Number(single.get('page') ?? '1');
        const pageSize = Number(single.get('pageSize') ?? '20');
        if (status !== undefined && !includes(STATUSES, status)) {
          return validation('query.status');
        }
        if (priority !== undefined && !includes(PRIORITIES, priority)) {
          return validation('query.priority');
        }
        if (type !== undefined && !includes(TYPES, type)) {
          return validation('query.type');
        }
        if (assigneeId !== undefined && !isId(assigneeId)) {
          return validation('query.assigneeId');
        }
        if (q !== undefined && (q.length > 100 || q.trim() === '')) {
          return validation('query.q');
        }
        if (!SORT_FIELDS.some((field) => sort === field || sort === `-${field}`)) {
          return validation('query.sort');
        }
        if (!Number.isInteger(page) || page < 1 || page > 1000) {
          return validation('query.page');
        }
        if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
          return validation('query.pageSize');
        }
        const project = loadProject(params['projectId']);
        if (project instanceof Response) {
          return project;
        }
        const terms = (q ?? '').toLowerCase().split(/\s+/u).filter(Boolean);
        const matching = state.tasks.filter(
          (task) =>
            task.projectId === project.id &&
            (status === undefined || task.status === status) &&
            (priority === undefined || task.priority === priority) &&
            (type === undefined || task.type === type) &&
            (assigneeId === undefined || task.assigneeId === assigneeId) &&
            (terms.length === 0 ||
              terms.some((term) => `${task.title} ${task.description}`.toLowerCase().includes(term))),
        );
        const data = sortTasks(matching, sort)
          .slice((page - 1) * pageSize, page * pageSize)
          .map(serializeTask);
        return HttpResponse.json({ data, meta: { page, pageSize, total: matching.length } });
      }),
    ),
    http.post(
      `${API}/projects/:projectId/tasks`,
      route('create', true, async (request, params) => {
        const body = await readBody(request);
        if (body === null) {
          return validation('body');
        }
        for (const [key, value] of Object.entries(body)) {
          if (!CREATABLE.has(key)) {
            return validation(key);
          }
          const invalid = invalidField(key, value);
          if (invalid !== null) {
            return validation(invalid);
          }
        }
        if (body['title'] === undefined) {
          return validation('title');
        }
        if (body['type'] === undefined) {
          return validation('type');
        }
        const project = loadProject(params['projectId']);
        if (project instanceof Response) {
          return project;
        }
        if (project.archived) {
          return errorResponse(422, 'PROJECT_ARCHIVED');
        }
        if (state.quotaReached) {
          return errorResponse(422, 'QUOTA_EXCEEDED');
        }
        const assigneeId = (body['assigneeId'] as string | null | undefined) ?? null;
        if (assigneeId !== null && !isMember(project, assigneeId)) {
          return errorResponse(422, 'ASSIGNEE_NOT_MEMBER');
        }
        created += 1;
        const task = makeTask({
          id: `${'7'.repeat(22)}${String(created).padStart(2, '0')}`,
          projectId: project.id,
          code: `${project.key}-${100 + created}`,
          title: (body['title'] as string).trim(),
          description: typeof body['description'] === 'string' ? body['description'].trim() : '',
          status: 'todo',
          priority: (body['priority'] as StoredTask['priority'] | undefined) ?? 'medium',
          type: body['type'] as StoredTask['type'],
          assigneeId,
          reporterId: state.actor.id,
          dueDate: typeof body['dueDate'] === 'string' ? new Date(body['dueDate']).toISOString() : null,
          estimate: (body['estimate'] as number | null | undefined) ?? null,
          createdAt: NOW,
          updatedAt: NOW,
        });
        state.tasks.push(task);
        return HttpResponse.json(serializeTask(task), { status: 201 });
      }),
    ),
    http.get(
      `${API}/tasks/:taskId`,
      route('get', false, (_request, params) => {
        const loaded = loadTask(params['taskId']);
        return loaded instanceof Response ? loaded : HttpResponse.json(serializeTask(loaded.task));
      }),
    ),
    http.patch(
      `${API}/tasks/:taskId/status`,
      route('status', true, async (request, params) => {
        const body = await readBody(request);
        if (body === null || Object.keys(body).some((key) => key !== 'status') || !includes(STATUSES, body['status'])) {
          return validation('status');
        }
        const loaded = loadTask(params['taskId']);
        if (loaded instanceof Response) {
          return loaded;
        }
        if (loaded.project.archived) {
          return errorResponse(422, 'PROJECT_ARCHIVED');
        }
        if (loaded.task.status !== body['status']) {
          loaded.task.status = body['status'] as StoredTask['status'];
          loaded.task.updatedAt = NOW;
        }
        return HttpResponse.json(serializeTask(loaded.task));
      }),
    ),
    http.patch(
      `${API}/tasks/:taskId`,
      route('update', true, async (request, params) => {
        const body = await readBody(request);
        if (body === null || Object.keys(body).length === 0) {
          return validation('body');
        }
        for (const [key, value] of Object.entries(body)) {
          if (!EDITABLE.has(key)) {
            return validation(key);
          }
          const invalid = invalidField(key, value);
          if (invalid !== null) {
            return validation(invalid);
          }
        }
        const loaded = loadTask(params['taskId']);
        if (loaded instanceof Response) {
          return loaded;
        }
        const { task, project } = loaded;
        if (project.archived) {
          return errorResponse(422, 'PROJECT_ARCHIVED');
        }
        if ('assigneeId' in body && body['assigneeId'] !== null && body['assigneeId'] !== task.assigneeId) {
          if (!isMember(project, body['assigneeId'])) {
            return errorResponse(422, 'ASSIGNEE_NOT_MEMBER');
          }
        }
        for (const [key, value] of Object.entries(body)) {
          const field = key as keyof StoredTask;
          const next =
            typeof value === 'string' && (key === 'title' || key === 'description')
              ? value.trim()
              : key === 'dueDate' && typeof value === 'string'
                ? new Date(value).toISOString()
                : value;
          (task as unknown as Record<string, unknown>)[field] = next;
        }
        task.updatedAt = NOW;
        return HttpResponse.json(serializeTask(task));
      }),
    ),
    http.delete(
      `${API}/tasks/:taskId`,
      route('remove', true, (_request, params) => {
        const loaded = loadTask(params['taskId']);
        if (loaded instanceof Response) {
          return loaded;
        }
        const { task, project } = loaded;
        if (roleIn(project) !== 'owner' && task.reporterId !== state.actor.id) {
          return errorResponse(403, 'FORBIDDEN');
        }
        if (project.archived) {
          return errorResponse(422, 'PROJECT_ARCHIVED');
        }
        state.tasks = state.tasks.filter((candidate) => candidate !== task);
        return new HttpResponse(null, { status: 204 });
      }),
    ),
  ];

  return { state, handlers };
}

export type TasksServer = ReturnType<typeof createTasksServer>;

// Petición `n` de una ruta y sus parámetros de búsqueda.
export function requestsOf(server: TasksServer, route: TaskRoute): RecordedRequest[] {
  return server.state.requests.filter((request) => request.route === route);
}

export function searchOf(request: RecordedRequest | undefined): URLSearchParams {
  return new URL(request?.url ?? 'http://localhost/').searchParams;
}
