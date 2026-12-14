import { beforeEach, describe, expect, it } from 'vitest';

import { CreateProject } from '#src/modules/projects/application/CreateProject.js';
import { GetProject } from '#src/modules/projects/application/GetProject.js';
import { ListProjects } from '#src/modules/projects/application/ListProjects.js';
import { ProjectAccessGuard } from '#src/modules/projects/application/ProjectAccessGuard.js';
import { ProjectPresenter, UNKNOWN_MEMBER_NAME } from '#src/modules/projects/application/ProjectPresenter.js';
import { ArchiveProject, UnarchiveProject } from '#src/modules/projects/application/SetProjectArchived.js';
import { UpdateProject } from '#src/modules/projects/application/UpdateProject.js';
import {
  ForbiddenError,
  ProjectArchivedError,
  ProjectKeyTakenError,
  ProjectNotFoundError,
  QuotaExceededError,
} from '#src/modules/projects/domain/errors.js';
import type { Project } from '#src/modules/projects/domain/Project.js';
import { InMemoryProjectRepository } from '#src/modules/projects/infrastructure/persistence/InMemoryProjectRepository.js';
import { InMemoryUserDirectory } from '#src/modules/projects/infrastructure/persistence/InMemoryUserDirectory.js';
import { RecordingSecurityEvents } from '../../../../test/support/app.js';
import { MutableClock } from '../../../../test/support/auth.js';

const AUDIT = { ip: '203.0.113.9', requestId: 'req-9' };
const OWNER = 'a'.repeat(24);
const MEMBER = 'b'.repeat(24);
const OUTSIDER = 'c'.repeat(24);
const MISSING = 'f'.repeat(24);

const setup = (quota?: number) => {
  const clock = new MutableClock();
  const projects = new InMemoryProjectRepository();
  const directory = new InMemoryUserDirectory();
  const events = new RecordingSecurityEvents();
  const guard = new ProjectAccessGuard(projects, events);
  const presenter = new ProjectPresenter(directory);
  directory.add({ id: OWNER, name: 'Olga Owner', email: 'olga@example.com' });
  directory.add({ id: MEMBER, name: 'Mario Member', email: 'mario@example.com' });
  directory.add({ id: OUTSIDER, name: 'Óscar Outsider', email: 'oscar@example.com' });
  const setArchived = { projects, guard, presenter, events, clock };
  return {
    clock,
    projects,
    directory,
    events,
    create: new CreateProject({ projects, presenter, clock, ...(quota === undefined ? {} : { quota }) }),
    list: new ListProjects(projects, presenter),
    get: new GetProject(guard, presenter),
    update: new UpdateProject({ projects, guard, presenter, clock }),
    archive: new ArchiveProject(setArchived),
    unarchive: new UnarchiveProject(setArchived),
  };
};

type Context = ReturnType<typeof setup>;

const seed = (ctx: Context, overrides: Partial<Project> = {}): Project =>
  ctx.projects.add({
    id: ctx.projects.nextId(),
    key: 'SEED',
    name: 'Proyecto sembrado',
    description: '',
    createdBy: OWNER,
    members: [
      { userId: OWNER, role: 'owner' },
      { userId: MEMBER, role: 'member' },
    ],
    archived: false,
    createdAt: ctx.clock.now(),
    updatedAt: ctx.clock.now(),
    ...overrides,
  });

describe('CreateProject', () => {
  it('el creador queda como único owner; description vacía por defecto (D-17)', async () => {
    const ctx = setup();
    const view = await ctx.create.execute({ actorId: OWNER, key: 'WEB', name: 'Web' });
    expect(view.project).toMatchObject({ key: 'WEB', name: 'Web', description: '', createdBy: OWNER, archived: false });
    expect(view.project.members).toEqual([{ userId: OWNER, role: 'owner' }]);
    expect(view.members).toEqual([{ userId: OWNER, name: 'Olga Owner', role: 'owner', email: 'olga@example.com' }]);
  });

  it('key duplicada: 409 PROJECT_KEY_TAKEN', async () => {
    const ctx = setup();
    await ctx.create.execute({ actorId: OWNER, key: 'WEB', name: 'Web' });
    await expect(ctx.create.execute({ actorId: MEMBER, key: 'WEB', name: 'Otra' })).rejects.toBeInstanceOf(
      ProjectKeyTakenError,
    );
  });

  it('REQ-Z09: con la cuota llena da 422 QUOTA_EXCEEDED sin crear nada', async () => {
    const ctx = setup(2);
    await ctx.create.execute({ actorId: OWNER, key: 'AA', name: 'Uno' });
    seed(ctx, { key: 'BB' });
    await expect(ctx.create.execute({ actorId: OWNER, key: 'CC', name: 'Tres' })).rejects.toBeInstanceOf(
      QuotaExceededError,
    );
    expect(ctx.projects.projects.size).toBe(2);
  });

  it('la cuota cuenta pertenencias, no solo proyectos creados (D-25)', async () => {
    const ctx = setup(1);
    seed(ctx);
    await expect(ctx.create.execute({ actorId: MEMBER, key: 'NEW', name: 'Nuevo' })).rejects.toBeInstanceOf(
      QuotaExceededError,
    );
  });

  it('si tras insertar las pertenencias superan la cuota, compensa borrando el creado', async () => {
    const ctx = setup(1);
    // Simula la carrera: el recuento previo aún no ve el proyecto concurrente.
    const countForMember = ctx.projects.countForMember.bind(ctx.projects);
    let first = true;
    ctx.projects.countForMember = async (userId) => {
      const count = await countForMember(userId);
      if (first) {
        first = false;
        seed(ctx, { key: 'RACE' });
        return 0;
      }
      return count;
    };
    await expect(ctx.create.execute({ actorId: OWNER, key: 'LOST', name: 'Perdedor' })).rejects.toBeInstanceOf(
      QuotaExceededError,
    );
    expect([...ctx.projects.projects.values()].map((project) => project.key)).toEqual(['RACE']);
  });
});

describe('ProjectAccessGuard y GetProject (§3.6)', () => {
  let ctx: Context;
  let project: Project;
  beforeEach(() => {
    ctx = setup();
    project = seed(ctx);
  });

  it('un no miembro y un ID inexistente dan el mismo error PROJECT_NOT_FOUND', async () => {
    const outsider = await ctx.get.execute({ actorId: OUTSIDER, projectId: project.id }).catch((e: unknown) => e);
    const missing = await ctx.get.execute({ actorId: OWNER, projectId: MISSING }).catch((e: unknown) => e);
    expect(outsider).toBeInstanceOf(ProjectNotFoundError);
    expect(missing).toBeInstanceOf(ProjectNotFoundError);
    expect((outsider as Error).message).toBe((missing as Error).message);
  });

  it('un member lo ve, también archivado, sin email de los miembros', async () => {
    ctx.projects.add({ ...project, archived: true });
    const view = await ctx.get.execute({ actorId: MEMBER, projectId: project.id });
    expect(view.project.archived).toBe(true);
    for (const member of view.members) {
      expect(Object.hasOwn(member, 'email')).toBe(false);
    }
  });

  it('un owner ve el email de todos los miembros', async () => {
    const view = await ctx.get.execute({ actorId: OWNER, projectId: project.id });
    expect(view.members.map((member) => member.email)).toEqual(['olga@example.com', 'mario@example.com']);
  });

  it('createdBy no da permisos: un creador degradado a member recibe 403', async () => {
    ctx.projects.add({
      ...project,
      members: [
        { userId: OWNER, role: 'member' },
        { userId: MEMBER, role: 'owner' },
      ],
    });
    await expect(
      ctx.update.execute({ actorId: OWNER, projectId: project.id, change: { name: 'Nuevo' }, audit: AUDIT }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('ProjectPresenter', () => {
  it('resuelve los miembros de todos los proyectos con una sola consulta al directorio', async () => {
    const ctx = setup();
    seed(ctx, { key: 'AA' });
    seed(ctx, { key: 'BB', members: [{ userId: OWNER, role: 'owner' }] });
    const result = await ctx.list.execute({ actorId: OWNER, page: { page: 1, pageSize: 20 } });
    expect(result.data).toHaveLength(2);
    expect(ctx.directory.calls).toBe(1);
  });

  it('un miembro que el directorio no encuentra sale como «Usuario eliminado», sin email', async () => {
    const ctx = setup();
    const ghost = 'd'.repeat(24);
    const project = seed(ctx, {
      members: [
        { userId: OWNER, role: 'owner' },
        { userId: ghost, role: 'member' },
      ],
    });
    const view = await ctx.get.execute({ actorId: OWNER, projectId: project.id });
    expect(view.members[1]).toEqual({ userId: ghost, name: UNKNOWN_MEMBER_NAME, role: 'member' });
  });
});

describe('ListProjects', () => {
  it('solo los proyectos del actor, con archivados, en orden -createdAt y -id, con meta.total', async () => {
    const ctx = setup();
    const a = seed(ctx, { key: 'AA' });
    ctx.clock.advance(60);
    const b = seed(ctx, { key: 'BB', archived: true, createdAt: ctx.clock.now() });
    const c = seed(ctx, { key: 'CC', createdAt: ctx.clock.now() });
    seed(ctx, { key: 'DD', members: [{ userId: OUTSIDER, role: 'owner' }] });
    const page1 = await ctx.list.execute({ actorId: MEMBER, page: { page: 1, pageSize: 2 } });
    const page2 = await ctx.list.execute({ actorId: MEMBER, page: { page: 2, pageSize: 2 } });
    expect(page1.data.map((view) => view.project.id)).toEqual([c.id, b.id]);
    expect(page2.data.map((view) => view.project.id)).toEqual([a.id]);
    expect(page1.meta).toEqual({ page: 1, pageSize: 2, total: 3 });
  });
});

describe('UpdateProject', () => {
  let ctx: Context;
  let project: Project;
  beforeEach(() => {
    ctx = setup();
    project = seed(ctx);
  });

  it('owner: cambia name y description y updatedAt', async () => {
    ctx.clock.advance(30);
    const view = await ctx.update.execute({
      actorId: OWNER,
      projectId: project.id,
      change: { name: 'Renombrado', description: 'Texto' },
      audit: AUDIT,
    });
    expect(view.project).toMatchObject({ name: 'Renombrado', description: 'Texto', key: 'SEED' });
    expect(view.project.updatedAt).toEqual(ctx.clock.now());
  });

  it('orden 404 → 403 → 422 (§3.7)', async () => {
    ctx.projects.add({ ...project, archived: true });
    const change = { name: 'Nuevo' };
    await expect(
      ctx.update.execute({ actorId: OUTSIDER, projectId: project.id, change, audit: AUDIT }),
    ).rejects.toBeInstanceOf(ProjectNotFoundError);
    await expect(
      ctx.update.execute({ actorId: MEMBER, projectId: project.id, change, audit: AUDIT }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      ctx.update.execute({ actorId: OWNER, projectId: project.id, change, audit: AUDIT }),
    ).rejects.toBeInstanceOf(ProjectArchivedError);
  });

  it('un 403 emite abuse.forbidden con projectId y sin nombre ni descripción', async () => {
    await ctx.update
      .execute({ actorId: MEMBER, projectId: project.id, change: { name: 'Nuevo' }, audit: AUDIT })
      .catch(() => undefined);
    expect(ctx.events.events).toEqual([
      {
        event: 'abuse.forbidden',
        userId: MEMBER,
        ip: AUDIT.ip,
        requestId: AUDIT.requestId,
        result: 'failure',
        details: { projectId: project.id },
      },
    ]);
  });

  it('una carrera que archiva entre la lectura y la escritura da 422, sin editar', async () => {
    const findForMember = ctx.projects.findForMember.bind(ctx.projects);
    let first = true;
    ctx.projects.findForMember = async (projectId, userId) => {
      const found = await findForMember(projectId, userId);
      if (first && found !== null) {
        first = false;
        ctx.projects.add({ ...found, archived: true });
      }
      return found;
    };
    await expect(
      ctx.update.execute({ actorId: OWNER, projectId: project.id, change: { name: 'Nuevo' }, audit: AUDIT }),
    ).rejects.toBeInstanceOf(ProjectArchivedError);
    expect(ctx.projects.projects.get(project.id)?.name).toBe('Proyecto sembrado');
  });
});

describe('ArchiveProject y UnarchiveProject (D-10)', () => {
  let ctx: Context;
  let project: Project;
  beforeEach(() => {
    ctx = setup();
    project = seed(ctx);
  });

  it('archivar: cambia el estado y updatedAt y emite project.archived con projectId', async () => {
    ctx.clock.advance(10);
    const view = await ctx.archive.execute({ actorId: OWNER, projectId: project.id, audit: AUDIT });
    expect(view.project.archived).toBe(true);
    expect(view.project.updatedAt).toEqual(ctx.clock.now());
    expect(ctx.events.events).toEqual([
      {
        event: 'project.archived',
        userId: OWNER,
        ip: AUDIT.ip,
        requestId: AUDIT.requestId,
        result: 'success',
        details: { projectId: project.id },
      },
    ]);
  });

  it('archivar dos veces es idempotente: sin cambiar updatedAt ni emitir otro evento', async () => {
    await ctx.archive.execute({ actorId: OWNER, projectId: project.id, audit: AUDIT });
    const before = ctx.projects.projects.get(project.id)?.updatedAt;
    ctx.clock.advance(10);
    const view = await ctx.archive.execute({ actorId: OWNER, projectId: project.id, audit: AUDIT });
    expect(view.project.archived).toBe(true);
    expect(view.project.updatedAt).toEqual(before);
    expect(ctx.events.events.map((event) => event.event)).toEqual(['project.archived']);
  });

  it('desarchivar: emite project.unarchived; repetido, sin evento', async () => {
    ctx.projects.add({ ...project, archived: true });
    const view = await ctx.unarchive.execute({ actorId: OWNER, projectId: project.id, audit: AUDIT });
    expect(view.project.archived).toBe(false);
    await ctx.unarchive.execute({ actorId: OWNER, projectId: project.id, audit: AUDIT });
    expect(ctx.events.events.map((event) => event.event)).toEqual(['project.unarchived']);
  });

  it('member: 403 (también si ya está archivado); no miembro: 404', async () => {
    await expect(ctx.archive.execute({ actorId: MEMBER, projectId: project.id, audit: AUDIT })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    ctx.projects.add({ ...project, archived: true });
    await expect(ctx.archive.execute({ actorId: MEMBER, projectId: project.id, audit: AUDIT })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(
      ctx.unarchive.execute({ actorId: OUTSIDER, projectId: project.id, audit: AUDIT }),
    ).rejects.toBeInstanceOf(ProjectNotFoundError);
    expect(ctx.projects.projects.get(project.id)?.archived).toBe(true);
  });
});
