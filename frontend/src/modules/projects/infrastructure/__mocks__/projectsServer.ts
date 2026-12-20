// Backend falso del módulo projects para los tests (plan-frontend §6.1 y §6.2), según openapi.yaml
// y docs/backend/projects.md: proyectos (BE-F5), invitaciones y miembros (BE-F6).
//
// - Orden del backend: autenticación → CSRF (mutaciones) → validación (400) → pertenencia (404) →
//   rol (403) → archivado o regla de negocio (422).
// - `email` de los miembros solo si quien pide es `owner` (SEC-017).
// - Invitar responde siempre el mismo 202, con cuenta, sin cuenta o ya miembro (SEC-014).
// - Guarda cada petición (método, ruta y cuerpo) y admite `override` por ruta para cada error.
// - Sirve también `GET /auth/csrf` y `GET /auth/me` (el usuario actor), que usan el cliente HTTP y
//   el módulo auth en los tests de páginas.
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
export const OTHER_OWNER: TestUser = { id: 'cccccccccccccccccccccccc', name: 'Carla Ruiz', email: 'carla@example.com' };
// Usuario con cuenta que todavía no es miembro: recibe invitaciones.
export const INVITEE: TestUser = { id: 'dddddddddddddddddddddddd', name: 'Dani Sanz', email: 'dani@example.com' };

const KNOWN_USERS: readonly TestUser[] = [OWNER, MEMBER, OTHER_OWNER, INVITEE];

export const PROJECT_ID = '0123456789abcdef01234567';
export const ARCHIVED_ID = '0123456789abcdef0123abcd';
export const UNKNOWN_ID = 'ffffffffffffffffffffffff';

export interface StoredProject {
  id: string;
  key: string;
  name: string;
  description: string;
  createdBy: string;
  members: { user: TestUser; role: 'owner' | 'member' }[];
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export function makeProject(overrides: Partial<StoredProject> = {}): StoredProject {
  return {
    id: PROJECT_ID,
    key: 'WEB',
    name: 'Web corporativa',
    description: 'Rediseño de la web.\nSegunda línea.',
    createdBy: OWNER.id,
    members: [
      { user: OWNER, role: 'owner' },
      { user: MEMBER, role: 'member' },
    ],
    archived: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

export interface StoredInvitation {
  id: string;
  projectId: string;
  email: string;
  role: 'owner' | 'member';
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  invitedBy: string;
  expiresAt: string;
}

export const INVITATION_ID = '1111111111111111111111aa';

export function makeInvitation(overrides: Partial<StoredInvitation> = {}): StoredInvitation {
  return {
    id: INVITATION_ID,
    projectId: PROJECT_ID,
    email: INVITEE.email,
    role: 'member',
    status: 'pending',
    invitedBy: OWNER.id,
    expiresAt: '2026-12-29T12:00:00.000Z',
    ...overrides,
  };
}

const ROUTES = [
  'csrf',
  'me',
  'list',
  'create',
  'get',
  'update',
  'archive',
  'unarchive',
  'invite',
  'projectInvitations',
  'cancelInvitation',
  'myInvitations',
  'accept',
  'decline',
  'changeRole',
  'removeMember',
  'leave',
] as const;

export type ProjectRoute = (typeof ROUTES)[number];

export interface RecordedRequest {
  readonly route: ProjectRoute;
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

export interface ProjectsServerState {
  actor: TestUser;
  projects: StoredProject[];
  calls: Record<ProjectRoute, number>;
  requests: RecordedRequest[];
  invitations: StoredInvitation[];
  // Responde 422 `QUOTA_EXCEEDED` al crear.
  quotaReached: boolean;
  // Responde 422 `QUOTA_EXCEEDED` al invitar y al aceptar (100 miembros).
  memberQuotaReached: boolean;
  csrfCookie: string | null;
  override: Partial<Record<ProjectRoute, () => Response | Promise<Response>>>;
}

const REQUEST_ID = '00000000-0000-4000-8000-000000000003';
const NOW = '2026-12-15T12:00:00.000Z';

export function errorResponse(
  status: number,
  code: string,
  options: { details?: { field: string; message: string }[]; headers?: Record<string, string> } = {},
): Response {
  return HttpResponse.json(
    {
      error: { code, message: `Mensaje del backend (${code})`, details: options.details ?? [], requestId: REQUEST_ID },
    },
    { status, headers: options.headers },
  );
}

const validation = (field: string) =>
  errorResponse(400, 'VALIDATION_ERROR', { details: [{ field, message: `Mensaje del backend (${field})` }] });

export function serialize(project: StoredProject, actor: TestUser) {
  const owner = project.members.some((member) => member.user.id === actor.id && member.role === 'owner');
  return {
    id: project.id,
    key: project.key,
    name: project.name,
    description: project.description,
    createdBy: project.createdBy,
    members: project.members.map(({ user, role }) =>
      owner
        ? { userId: user.id, name: user.name, role, email: user.email }
        : { userId: user.id, name: user.name, role },
    ),
    archived: project.archived,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

const ALLOWED_UPDATE = new Set(['name', 'description']);

export function createProjectsServer(
  initial: Partial<Omit<ProjectsServerState, 'calls' | 'requests' | 'csrfCookie'>> = {},
) {
  const state: ProjectsServerState = {
    actor: OWNER,
    projects: [makeProject()],
    calls: Object.fromEntries(ROUTES.map((name) => [name, 0])) as Record<ProjectRoute, number>,
    requests: [],
    invitations: [],
    quotaReached: false,
    memberQuotaReached: false,
    csrfCookie: null,
    override: {},
    ...initial,
  };
  let created = 0;

  const record = async (route: ProjectRoute, request: Request) => {
    state.calls[route] += 1;
    const text = await request.clone().text();
    state.requests.push({
      route,
      method: request.method,
      url: request.url,
      body: text === '' ? undefined : (JSON.parse(text) as unknown),
    });
  };

  const roleOf = (project: StoredProject) => project.members.find((member) => member.user.id === state.actor.id)?.role;

  type Params = Readonly<Record<string, string | readonly string[] | undefined>>;
  type Handler = (request: Request, params: Params) => Response | Promise<Response>;
  const route =
    (name: ProjectRoute, csrf: boolean, handler: Handler) =>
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

  // Pertenencia (404) y, si se pide, rol `owner` (403).
  const load = (params: Params, owner: boolean): StoredProject | Response => {
    const id = String(params['projectId']);
    if (!/^[0-9a-f]{24}$/u.test(id)) {
      return validation('params.projectId');
    }
    const project = state.projects.find((candidate) => candidate.id === id);
    const role = project ? roleOf(project) : undefined;
    if (!project || role === undefined) {
      return errorResponse(404, 'PROJECT_NOT_FOUND');
    }
    if (owner && role !== 'owner') {
      return errorResponse(403, 'FORBIDDEN');
    }
    return project;
  };

  const json = (project: StoredProject, status = 200) => HttpResponse.json(serialize(project, state.actor), { status });

  const handlers: HttpHandler[] = [
    http.get(
      `${API}/auth/csrf`,
      route('csrf', false, () => {
        state.csrfCookie = `csrf-projects-${state.calls.csrf}`;
        return HttpResponse.json({ csrfToken: state.csrfCookie });
      }),
    ),
    http.get(
      `${API}/auth/me`,
      route('me', false, () => HttpResponse.json(state.actor)),
    ),
    http.get(
      `${API}/projects`,
      route('list', false, (request) => {
        const url = new URL(request.url);
        const page = Number(url.searchParams.get('page') ?? '1');
        const pageSize = Number(url.searchParams.get('pageSize') ?? '20');
        const mine = state.projects
          .filter((project) => roleOf(project) !== undefined)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
        const data = mine
          .slice((page - 1) * pageSize, page * pageSize)
          .map((project) => serialize(project, state.actor));
        return HttpResponse.json({ data, meta: { page, pageSize, total: mine.length } });
      }),
    ),
    http.post(
      `${API}/projects`,
      route('create', true, async (request) => {
        const body = (await request.clone().json()) as Record<string, unknown>;
        const key = typeof body['key'] === 'string' ? body['key'] : '';
        if (!/^[A-Z]{2,6}$/u.test(key)) {
          return validation('key');
        }
        if (state.projects.some((project) => project.key === key)) {
          return errorResponse(409, 'PROJECT_KEY_TAKEN');
        }
        if (state.quotaReached) {
          return errorResponse(422, 'QUOTA_EXCEEDED');
        }
        created += 1;
        const project = makeProject({
          id: `${'d'.repeat(22)}${String(created).padStart(2, '0')}`,
          key,
          name: String(body['name']).trim(),
          description: typeof body['description'] === 'string' ? body['description'].trim() : '',
          createdBy: state.actor.id,
          members: [{ user: state.actor, role: 'owner' }],
          createdAt: NOW,
          updatedAt: NOW,
        });
        state.projects.push(project);
        return json(project, 201);
      }),
    ),
    http.get(
      `${API}/projects/:projectId`,
      route('get', false, (_request, params) => {
        const project = load(params, false);
        return project instanceof Response ? project : json(project);
      }),
    ),
    http.patch(
      `${API}/projects/:projectId`,
      route('update', true, async (request, params) => {
        const body = (await request.clone().json()) as Record<string, unknown>;
        const keys = Object.keys(body);
        if (keys.length === 0 || keys.some((key) => !ALLOWED_UPDATE.has(key))) {
          return validation('body');
        }
        const project = load(params, true);
        if (project instanceof Response) {
          return project;
        }
        if (project.archived) {
          return errorResponse(422, 'PROJECT_ARCHIVED');
        }
        if (typeof body['name'] === 'string') {
          project.name = body['name'].trim();
        }
        if (typeof body['description'] === 'string') {
          project.description = body['description'].trim();
        }
        project.updatedAt = NOW;
        return json(project);
      }),
    ),
    ...(['archive', 'unarchive'] as const).map((action) =>
      http.post(
        `${API}/projects/:projectId/${action}`,
        route(action, true, (_request, params) => {
          const project = load(params, true);
          if (project instanceof Response) {
            return project;
          }
          project.archived = action === 'archive';
          return json(project);
        }),
      ),
    ),
    ...membershipHandlers(),
  ];

  // Invitaciones y miembros (BE-F6), con el orden de errores de openapi.yaml.
  function membershipHandlers(): HttpHandler[] {
    const pageOf = <T>(request: Request, items: T[]) => {
      const url = new URL(request.url);
      const page = Number(url.searchParams.get('page') ?? '1');
      const pageSize = Number(url.searchParams.get('pageSize') ?? '20');
      return {
        data: items.slice((page - 1) * pageSize, page * pageSize),
        meta: { page, pageSize, total: items.length },
      };
    };
    const byExpiry = (a: StoredInvitation, b: StoredInvitation) =>
      b.expiresAt.localeCompare(a.expiresAt) || b.id.localeCompare(a.id);
    const owners = (project: StoredProject) => project.members.filter((member) => member.role === 'owner').length;
    const mineOpen = (id: string) =>
      state.invitations.find(
        (invitation) =>
          invitation.id === id && invitation.status === 'pending' && invitation.email === state.actor.email,
      );
    const noContent = () => new HttpResponse(null, { status: 204 });
    const invitationNotFound = () => errorResponse(404, 'INVITATION_NOT_FOUND');
    let invited = 0;

    return [
      http.post(
        `${API}/projects/:projectId/invitations`,
        route('invite', true, async (request, params) => {
          const body = (await request.clone().json()) as Record<string, unknown>;
          const keys = Object.keys(body);
          const email = typeof body['email'] === 'string' ? body['email'].trim().toLowerCase() : '';
          if (keys.some((key) => key !== 'email' && key !== 'role')) {
            return validation('body');
          }
          if (!/^[^@\s]+@[^@\s]+$/u.test(email)) {
            return validation('email');
          }
          if (body['role'] !== 'owner' && body['role'] !== 'member') {
            return validation('role');
          }
          const project = load(params, true);
          if (project instanceof Response) {
            return project;
          }
          if (project.archived) {
            return errorResponse(422, 'PROJECT_ARCHIVED');
          }
          if (state.memberQuotaReached) {
            return errorResponse(422, 'QUOTA_EXCEEDED');
          }
          const alreadyMember = project.members.some((member) => member.user.email === email);
          if (!alreadyMember) {
            const existing = state.invitations.find(
              (invitation) =>
                invitation.projectId === project.id && invitation.email === email && invitation.status === 'pending',
            );
            if (existing) {
              existing.role = body['role'];
              existing.invitedBy = state.actor.id;
            } else {
              invited += 1;
              state.invitations.push(
                makeInvitation({
                  id: `${'2'.repeat(22)}${String(invited).padStart(2, '0')}`,
                  projectId: project.id,
                  email,
                  role: body['role'],
                  invitedBy: state.actor.id,
                }),
              );
            }
          }
          return HttpResponse.json({ status: 'accepted' }, { status: 202 });
        }),
      ),
      http.get(
        `${API}/projects/:projectId/invitations`,
        route('projectInvitations', false, (request, params) => {
          const project = load(params, true);
          if (project instanceof Response) {
            return project;
          }
          const pending = state.invitations
            .filter((invitation) => invitation.projectId === project.id && invitation.status === 'pending')
            .sort(byExpiry);
          return HttpResponse.json(pageOf(request, pending));
        }),
      ),
      http.delete(
        `${API}/projects/:projectId/invitations/:invitationId`,
        route('cancelInvitation', true, (_request, params) => {
          const project = load(params, true);
          if (project instanceof Response) {
            return project;
          }
          const invitation = state.invitations.find(
            (candidate) =>
              candidate.id === params['invitationId'] &&
              candidate.projectId === project.id &&
              candidate.status === 'pending',
          );
          if (!invitation) {
            return invitationNotFound();
          }
          invitation.status = 'cancelled';
          return noContent();
        }),
      ),
      http.get(
        `${API}/invitations`,
        route('myInvitations', false, (request) => {
          const mine = state.invitations
            .filter((invitation) => invitation.status === 'pending' && invitation.email === state.actor.email)
            .sort(byExpiry)
            .map((invitation) => ({
              id: invitation.id,
              projectId: invitation.projectId,
              projectName: state.projects.find((project) => project.id === invitation.projectId)?.name ?? '',
              role: invitation.role,
              invitedByName: KNOWN_USERS.find((user) => user.id === invitation.invitedBy)?.name ?? 'Usuario eliminado',
              expiresAt: invitation.expiresAt,
            }));
          return HttpResponse.json(pageOf(request, mine));
        }),
      ),
      http.post(
        `${API}/invitations/:invitationId/accept`,
        route('accept', true, (_request, params) => {
          const invitation = mineOpen(String(params['invitationId']));
          const project = state.projects.find((candidate) => candidate.id === invitation?.projectId);
          if (!invitation || !project) {
            return invitationNotFound();
          }
          if (project.archived) {
            return errorResponse(422, 'PROJECT_ARCHIVED');
          }
          if (state.memberQuotaReached) {
            return errorResponse(422, 'QUOTA_EXCEEDED');
          }
          if (!project.members.some((member) => member.user.id === state.actor.id)) {
            project.members.push({ user: state.actor, role: invitation.role });
          }
          invitation.status = 'accepted';
          return json(project);
        }),
      ),
      http.post(
        `${API}/invitations/:invitationId/decline`,
        route('decline', true, (_request, params) => {
          const invitation = mineOpen(String(params['invitationId']));
          if (!invitation) {
            return invitationNotFound();
          }
          invitation.status = 'declined';
          return noContent();
        }),
      ),
      // Antes que `/members/:userId`, como en el backend.
      http.delete(
        `${API}/projects/:projectId/members/me`,
        route('leave', true, (_request, params) => {
          const project = load(params, false);
          if (project instanceof Response) {
            return project;
          }
          if (roleOf(project) === 'owner' && owners(project) === 1) {
            return errorResponse(422, 'LAST_OWNER');
          }
          project.members = project.members.filter((member) => member.user.id !== state.actor.id);
          return noContent();
        }),
      ),
      http.patch(
        `${API}/projects/:projectId/members/:userId`,
        route('changeRole', true, async (request, params) => {
          const body = (await request.clone().json()) as Record<string, unknown>;
          if (
            Object.keys(body).some((key) => key !== 'role') ||
            (body['role'] !== 'owner' && body['role'] !== 'member')
          ) {
            return validation('role');
          }
          const project = load(params, true);
          if (project instanceof Response) {
            return project;
          }
          const target = project.members.find((member) => member.user.id === params['userId']);
          if (!target) {
            return errorResponse(404, 'MEMBER_NOT_FOUND');
          }
          if (project.archived) {
            return errorResponse(422, 'PROJECT_ARCHIVED');
          }
          if (target.role === body['role']) {
            return json(project);
          }
          if (target.role === 'owner' && owners(project) === 1) {
            return errorResponse(422, 'LAST_OWNER');
          }
          target.role = body['role'];
          project.updatedAt = NOW;
          return json(project);
        }),
      ),
      http.delete(
        `${API}/projects/:projectId/members/:userId`,
        route('removeMember', true, (_request, params) => {
          const project = load(params, true);
          if (project instanceof Response) {
            return project;
          }
          const target = project.members.find((member) => member.user.id === params['userId']);
          if (!target) {
            return errorResponse(404, 'MEMBER_NOT_FOUND');
          }
          if (target.role === 'owner' && owners(project) === 1) {
            return errorResponse(422, 'LAST_OWNER');
          }
          project.members = project.members.filter((member) => member !== target);
          return noContent();
        }),
      ),
    ];
  }

  return { state, handlers };
}

export type ProjectsServer = ReturnType<typeof createProjectsServer>;
