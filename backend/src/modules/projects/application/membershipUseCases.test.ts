import { describe, expect, it } from 'vitest';

import { InviteMember } from '#src/modules/projects/application/InviteMember.js';
import { ChangeMemberRole, LeaveProject, RemoveMember } from '#src/modules/projects/application/Members.js';
import {
  AcceptInvitation,
  DeclineInvitation,
  ListMyInvitations,
} from '#src/modules/projects/application/MyInvitations.js';
import { ProjectAccessGuard } from '#src/modules/projects/application/ProjectAccessGuard.js';
import { CancelInvitation, ListProjectInvitations } from '#src/modules/projects/application/ProjectInvitations.js';
import { ProjectPresenter } from '#src/modules/projects/application/ProjectPresenter.js';
import {
  ForbiddenError,
  InvitationNotFoundError,
  LastOwnerError,
  MemberNotFoundError,
  MemberQuotaExceededError,
  ProjectArchivedError,
  ProjectNotFoundError,
} from '#src/modules/projects/domain/errors.js';
import type { Project, ProjectRole } from '#src/modules/projects/domain/Project.js';
import { InMemoryInvitationRepository } from '#src/modules/projects/infrastructure/persistence/InMemoryInvitationRepository.js';
import { InMemoryProjectRepository } from '#src/modules/projects/infrastructure/persistence/InMemoryProjectRepository.js';
import { InMemoryUserDirectory } from '#src/modules/projects/infrastructure/persistence/InMemoryUserDirectory.js';
import { RecordingSecurityEvents } from '../../../../test/support/app.js';
import { MutableClock } from '../../../../test/support/auth.js';

const AUDIT = { ip: '203.0.113.9', requestId: 'req-9' };
const OWNER = 'a'.repeat(24);
const MEMBER = 'b'.repeat(24);
const OUTSIDER = 'c'.repeat(24);
const SECOND_OWNER = 'd'.repeat(24);
const MISSING = 'e'.repeat(24);
const OUTSIDER_EMAIL = 'oscar@example.com';
const DAY = 86_400;

const setup = (memberQuota?: number) => {
  const clock = new MutableClock();
  const projects = new InMemoryProjectRepository();
  const invitations = new InMemoryInvitationRepository(projects);
  const directory = new InMemoryUserDirectory();
  const events = new RecordingSecurityEvents();
  const guard = new ProjectAccessGuard(projects, events);
  const presenter = new ProjectPresenter(directory);
  directory.add({ id: OWNER, name: 'Olga Owner', email: 'olga@example.com' });
  directory.add({ id: MEMBER, name: 'Mario Member', email: 'mario@example.com' });
  directory.add({ id: OUTSIDER, name: 'Óscar Outsider', email: OUTSIDER_EMAIL });
  directory.add({ id: SECOND_OWNER, name: 'Sara Second', email: 'sara@example.com' });
  const quota = memberQuota === undefined ? {} : { memberQuota };
  const respond = { invitations, projects, directory, presenter, events, clock, ...quota };
  const members = { projects, guard, presenter, events, clock };
  return {
    clock,
    projects,
    invitations,
    directory,
    events,
    invite: new InviteMember({ guard, invitations, directory, events, clock, ...quota }),
    listForProject: new ListProjectInvitations({ guard, invitations, events, clock }),
    cancel: new CancelInvitation({ guard, invitations, events, clock }),
    listMine: new ListMyInvitations({ invitations, directory, clock }),
    accept: new AcceptInvitation(respond),
    decline: new DeclineInvitation(respond),
    changeRole: new ChangeMemberRole(members),
    remove: new RemoveMember(members),
    leave: new LeaveProject(members),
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

const invite = (ctx: Context, projectId: string, email = OUTSIDER_EMAIL, role: ProjectRole = 'member') =>
  ctx.invite.execute({ actorId: OWNER, projectId, email, role, audit: AUDIT });

const onlyInvitation = (ctx: Context) => {
  const all = [...ctx.invitations.invitations.values()];
  expect(all).toHaveLength(1);
  return all[0]!;
};

const eventNames = (ctx: Context) => ctx.events.events.map((event) => event.event);

describe('InviteMember', () => {
  it('crea una invitación pending de 14 días con el email normalizado, y emite el evento sin email', async () => {
    const ctx = setup();
    const project = seed(ctx);
    await invite(ctx, project.id, '  Oscar@Example.COM ');
    const invitation = onlyInvitation(ctx);
    expect(invitation).toMatchObject({
      projectId: project.id,
      email: OUTSIDER_EMAIL,
      role: 'member',
      status: 'pending',
    });
    expect(invitation.expiresAt.getTime() - ctx.clock.now().getTime()).toBe(14 * DAY * 1000);
    expect(ctx.events.events).toEqual([
      {
        event: 'project.invitation.created',
        userId: OWNER,
        ...AUDIT,
        result: 'success',
        details: { projectId: project.id, invitationId: invitation.id, role: 'member', renewed: false },
      },
    ]);
    expect(JSON.stringify(ctx.events.events)).not.toContain('oscar');
  });

  it('un email sin cuenta también crea la invitación', async () => {
    const ctx = setup();
    const project = seed(ctx);
    await invite(ctx, project.id, 'nadie@example.com', 'owner');
    expect(onlyInvitation(ctx)).toMatchObject({ email: 'nadie@example.com', role: 'owner' });
  });

  it('ya miembro (D-42): no crea nada ni emite evento, y no falla', async () => {
    const ctx = setup();
    const project = seed(ctx);
    await expect(invite(ctx, project.id, 'MARIO@example.com')).resolves.toBeUndefined();
    expect(ctx.invitations.invitations.size).toBe(0);
    expect(ctx.events.events).toEqual([]);
  });

  it('reinvitar renueva la misma invitación (mismo id, rol, caducidad) y emite renewed', async () => {
    const ctx = setup();
    const project = seed(ctx);
    await invite(ctx, project.id);
    const first = onlyInvitation(ctx);
    ctx.clock.advance(15 * DAY); // caducada pero aún no borrada por el TTL
    await invite(ctx, project.id, OUTSIDER_EMAIL, 'owner');
    const renewed = onlyInvitation(ctx);
    expect(renewed.id).toBe(first.id);
    expect(renewed.role).toBe('owner');
    expect(renewed.expiresAt.getTime()).toBe(ctx.clock.now().getTime() + 14 * DAY * 1000);
    expect(ctx.events.events.at(-1)?.details).toMatchObject({ invitationId: first.id, renewed: true });
  });

  it('orden: no miembro 404 → member 403 (con abuse.forbidden) → archivado 422 → cuota 422', async () => {
    const ctx = setup(2);
    const project = seed(ctx);
    await expect(
      ctx.invite.execute({
        actorId: OUTSIDER,
        projectId: project.id,
        email: 'x@example.com',
        role: 'member',
        audit: AUDIT,
      }),
    ).rejects.toBeInstanceOf(ProjectNotFoundError);
    await expect(
      ctx.invite.execute({
        actorId: MEMBER,
        projectId: project.id,
        email: 'x@example.com',
        role: 'member',
        audit: AUDIT,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(eventNames(ctx)).toEqual(['abuse.forbidden']);
    const archived = seed(ctx, { archived: true });
    await expect(invite(ctx, archived.id)).rejects.toBeInstanceOf(ProjectArchivedError);
    // Dos miembros con cuota 2: incluso «ya miembro» da 422, antes de mirar el email.
    await expect(invite(ctx, project.id)).rejects.toBeInstanceOf(MemberQuotaExceededError);
    await expect(invite(ctx, project.id, 'mario@example.com')).rejects.toBeInstanceOf(MemberQuotaExceededError);
    expect(ctx.invitations.invitations.size).toBe(0);
  });

  it('respuesta neutra: con cuenta, sin cuenta y ya miembro hacen el mismo número de consultas al directorio', async () => {
    const ctx = setup();
    const project = seed(ctx);
    const calls: number[] = [];
    for (const email of [OUTSIDER_EMAIL, 'nadie@example.com', 'mario@example.com']) {
      const before = ctx.directory.calls;
      await invite(ctx, project.id, email);
      calls.push(ctx.directory.calls - before);
    }
    expect(calls).toEqual([1, 1, 1]);
  });
});

describe('ListProjectInvitations y CancelInvitation', () => {
  it('lista solo las vigentes del proyecto, la más reciente primero; solo owner', async () => {
    const ctx = setup();
    const project = seed(ctx);
    const other = seed(ctx);
    await invite(ctx, project.id, 'uno@example.com');
    ctx.clock.advance(60);
    await invite(ctx, project.id, 'dos@example.com');
    await invite(ctx, other.id, 'tres@example.com');
    const result = await ctx.listForProject.execute({
      actorId: OWNER,
      projectId: project.id,
      page: { page: 1, pageSize: 20 },
      audit: AUDIT,
    });
    expect(result.data.map((invitation) => invitation.email)).toEqual(['dos@example.com', 'uno@example.com']);
    expect(result.meta).toEqual({ page: 1, pageSize: 20, total: 2 });
    ctx.clock.advance(14 * DAY - 30); // «uno» ya ha caducado; «dos», no
    const later = await ctx.listForProject.execute({
      actorId: OWNER,
      projectId: project.id,
      page: { page: 1, pageSize: 20 },
      audit: AUDIT,
    });
    expect(later.data.map((invitation) => invitation.email)).toEqual(['dos@example.com']);
    await expect(
      ctx.listForProject.execute({
        actorId: MEMBER,
        projectId: project.id,
        page: { page: 1, pageSize: 20 },
        audit: AUDIT,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('cancelar: 204 en archivado (D-10); otro proyecto, no vigente o repetida dan 404', async () => {
    const ctx = setup();
    const project = seed(ctx);
    const other = seed(ctx);
    await invite(ctx, project.id);
    const invitation = onlyInvitation(ctx);
    await expect(
      ctx.cancel.execute({ actorId: OWNER, projectId: other.id, invitationId: invitation.id, audit: AUDIT }),
    ).rejects.toBeInstanceOf(InvitationNotFoundError);
    ctx.projects.projects.set(project.id, { ...ctx.projects.projects.get(project.id)!, archived: true });
    await ctx.cancel.execute({ actorId: OWNER, projectId: project.id, invitationId: invitation.id, audit: AUDIT });
    expect(onlyInvitation(ctx).status).toBe('cancelled');
    expect(ctx.events.events.at(-1)).toMatchObject({
      event: 'project.invitation.cancelled',
      details: { projectId: project.id, invitationId: invitation.id },
    });
    await expect(
      ctx.cancel.execute({ actorId: OWNER, projectId: project.id, invitationId: invitation.id, audit: AUDIT }),
    ).rejects.toBeInstanceOf(InvitationNotFoundError);
  });
});

describe('ListMyInvitations', () => {
  it('vigentes del email del actor con projectName e invitedByName, con dos consultas al directorio', async () => {
    const ctx = setup();
    const project = seed(ctx, { name: 'Alfa' });
    const archived = seed(ctx, { name: 'Beta', archived: false });
    await invite(ctx, project.id);
    ctx.clock.advance(60);
    await invite(ctx, archived.id, OUTSIDER_EMAIL, 'owner');
    await invite(ctx, project.id, 'otra@example.com');
    const before = ctx.directory.calls;
    const result = await ctx.listMine.execute({ actorId: OUTSIDER, page: { page: 1, pageSize: 20 } });
    expect(ctx.directory.calls - before).toBe(2);
    expect(result.meta.total).toBe(2);
    expect(
      result.data.map(({ invitation, invitedByName }) => [invitation.projectName, invitation.role, invitedByName]),
    ).toEqual([
      ['Beta', 'owner', 'Olga Owner'],
      ['Alfa', 'member', 'Olga Owner'],
    ]);
  });

  it('sin invitaciones: lista vacía', async () => {
    const ctx = setup();
    const result = await ctx.listMine.execute({ actorId: MEMBER, page: { page: 1, pageSize: 20 } });
    expect(result).toEqual({ data: [], meta: { page: 1, pageSize: 20, total: 0 } });
  });
});

describe('AcceptInvitation y DeclineInvitation', () => {
  it('aceptar: el invitado entra con el rol de la invitación y la invitación queda accepted', async () => {
    const ctx = setup();
    const project = seed(ctx);
    await invite(ctx, project.id, OUTSIDER_EMAIL, 'owner');
    const invitation = onlyInvitation(ctx);
    const view = await ctx.accept.execute({ actorId: OUTSIDER, invitationId: invitation.id, audit: AUDIT });
    expect(view.project.members).toContainEqual({ userId: OUTSIDER, role: 'owner' });
    // Como owner, ve los emails.
    expect(view.members.find((member) => member.userId === MEMBER)?.email).toBe('mario@example.com');
    expect(onlyInvitation(ctx).status).toBe('accepted');
    expect(ctx.events.events.at(-1)).toMatchObject({
      event: 'project.invitation.accepted',
      userId: OUTSIDER,
      details: { projectId: project.id, invitationId: invitation.id, role: 'owner' },
    });
  });

  it('otro usuario, inexistente, caducada o ya aceptada: 404 INVITATION_NOT_FOUND', async () => {
    const ctx = setup();
    const project = seed(ctx);
    await invite(ctx, project.id);
    const invitation = onlyInvitation(ctx);
    for (const [actorId, invitationId] of [
      [MEMBER, invitation.id],
      [OUTSIDER, MISSING],
    ] as const) {
      await expect(ctx.accept.execute({ actorId, invitationId, audit: AUDIT })).rejects.toBeInstanceOf(
        InvitationNotFoundError,
      );
      await expect(ctx.decline.execute({ actorId, invitationId, audit: AUDIT })).rejects.toBeInstanceOf(
        InvitationNotFoundError,
      );
    }
    await ctx.accept.execute({ actorId: OUTSIDER, invitationId: invitation.id, audit: AUDIT });
    await expect(
      ctx.accept.execute({ actorId: OUTSIDER, invitationId: invitation.id, audit: AUDIT }),
    ).rejects.toBeInstanceOf(InvitationNotFoundError);
    await invite(ctx, project.id, 'nuevo@example.com');
    ctx.directory.add({ id: MISSING, name: 'Nuevo', email: 'nuevo@example.com' });
    const pending = [...ctx.invitations.invitations.values()].find((candidate) => candidate.status === 'pending')!;
    ctx.clock.advance(14 * DAY + 1);
    await expect(
      ctx.accept.execute({ actorId: MISSING, invitationId: pending.id, audit: AUDIT }),
    ).rejects.toBeInstanceOf(InvitationNotFoundError);
  });

  it('proyecto archivado o cuota llena: 422 y la invitación sigue pending (D-10, D-25)', async () => {
    const ctx = setup(3);
    const project = seed(ctx);
    await invite(ctx, project.id);
    const invitation = onlyInvitation(ctx);
    ctx.projects.projects.set(project.id, { ...ctx.projects.projects.get(project.id)!, archived: true });
    await expect(
      ctx.accept.execute({ actorId: OUTSIDER, invitationId: invitation.id, audit: AUDIT }),
    ).rejects.toBeInstanceOf(ProjectArchivedError);
    ctx.projects.projects.set(project.id, {
      ...ctx.projects.projects.get(project.id)!,
      archived: false,
      members: [...ctx.projects.projects.get(project.id)!.members, { userId: SECOND_OWNER, role: 'member' }],
    });
    await expect(
      ctx.accept.execute({ actorId: OUTSIDER, invitationId: invitation.id, audit: AUDIT }),
    ).rejects.toBeInstanceOf(MemberQuotaExceededError);
    expect(onlyInvitation(ctx).status).toBe('pending');
  });

  it('si el paso 2 falla tras el 1, repetir la aceptación la completa sin duplicar al miembro', async () => {
    const ctx = setup();
    const project = seed(ctx);
    await invite(ctx, project.id);
    const invitation = onlyInvitation(ctx);
    const respond = ctx.invitations.respond.bind(ctx.invitations);
    ctx.invitations.respond = () => Promise.reject(new Error('fallo simulado del paso 2'));
    await expect(ctx.accept.execute({ actorId: OUTSIDER, invitationId: invitation.id, audit: AUDIT })).rejects.toThrow(
      'fallo simulado',
    );
    expect(onlyInvitation(ctx).status).toBe('pending');
    ctx.invitations.respond = respond;
    await ctx.accept.execute({ actorId: OUTSIDER, invitationId: invitation.id, audit: AUDIT });
    expect(onlyInvitation(ctx).status).toBe('accepted');
    expect(ctx.projects.projects.get(project.id)!.members.filter((member) => member.userId === OUTSIDER)).toHaveLength(
      1,
    );
  });

  it('rechazar: 204 también en archivado (D-10); el proyecto no cambia', async () => {
    const ctx = setup();
    const project = seed(ctx, { archived: true });
    ctx.projects.projects.set(project.id, { ...project, archived: false });
    await invite(ctx, project.id);
    ctx.projects.projects.set(project.id, { ...ctx.projects.projects.get(project.id)!, archived: true });
    const invitation = onlyInvitation(ctx);
    await ctx.decline.execute({ actorId: OUTSIDER, invitationId: invitation.id, audit: AUDIT });
    expect(onlyInvitation(ctx).status).toBe('declined');
    expect(ctx.projects.projects.get(project.id)!.members).toHaveLength(2);
    expect(ctx.events.events.at(-1)).toMatchObject({
      event: 'project.invitation.declined',
      details: { projectId: project.id, invitationId: invitation.id },
    });
  });
});

describe('ChangeMemberRole, RemoveMember y LeaveProject', () => {
  const change = (ctx: Context, projectId: string, userId: string, role: ProjectRole, actorId = OWNER) =>
    ctx.changeRole.execute({ actorId, projectId, userId, role, audit: AUDIT });

  it('cambia el rol y emite role_changed con el userId objetivo', async () => {
    const ctx = setup();
    const project = seed(ctx);
    ctx.clock.advance(60);
    const view = await change(ctx, project.id, MEMBER, 'owner');
    expect(view.project.members).toContainEqual({ userId: MEMBER, role: 'owner' });
    expect(view.project.updatedAt).toEqual(ctx.clock.now());
    expect(ctx.events.events.at(-1)).toMatchObject({
      event: 'project.member.role_changed',
      details: { projectId: project.id, targetUserId: MEMBER, role: 'owner' },
    });
  });

  it('mismo rol: 200 sin cambios ni evento', async () => {
    const ctx = setup();
    const project = seed(ctx);
    const view = await change(ctx, project.id, MEMBER, 'member');
    expect(view.project.updatedAt).toEqual(project.updatedAt);
    expect(ctx.events.events).toEqual([]);
  });

  it('orden: 404 proyecto → 403 → 404 MEMBER_NOT_FOUND → 422 archivado → 422 LAST_OWNER', async () => {
    const ctx = setup();
    const project = seed(ctx);
    await expect(change(ctx, project.id, MEMBER, 'owner', OUTSIDER)).rejects.toBeInstanceOf(ProjectNotFoundError);
    await expect(change(ctx, project.id, OUTSIDER, 'owner', MEMBER)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(change(ctx, project.id, OUTSIDER, 'owner')).rejects.toBeInstanceOf(MemberNotFoundError);
    await expect(change(ctx, project.id, OWNER, 'member')).rejects.toBeInstanceOf(LastOwnerError);
    const archived = seed(ctx, { archived: true });
    await expect(change(ctx, archived.id, OUTSIDER, 'owner')).rejects.toBeInstanceOf(MemberNotFoundError);
    await expect(change(ctx, archived.id, MEMBER, 'member')).rejects.toBeInstanceOf(ProjectArchivedError);
  });

  it('un owner puede degradarse si hay otro owner', async () => {
    const ctx = setup();
    const project = seed(ctx, {
      members: [
        { userId: OWNER, role: 'owner' },
        { userId: SECOND_OWNER, role: 'owner' },
      ],
    });
    const view = await change(ctx, project.id, OWNER, 'member');
    expect(view.project.members).toContainEqual({ userId: OWNER, role: 'member' });
    // Ya no es owner: no ve emails.
    expect(view.members.every((member) => member.email === undefined)).toBe(true);
  });

  it('quitar: 204 incluso archivado; el último owner no puede ser quitado; no miembro 404', async () => {
    const ctx = setup();
    const project = seed(ctx, { archived: true });
    await ctx.remove.execute({ actorId: OWNER, projectId: project.id, userId: MEMBER, audit: AUDIT });
    expect(ctx.projects.projects.get(project.id)!.members).toEqual([{ userId: OWNER, role: 'owner' }]);
    expect(ctx.events.events.at(-1)).toMatchObject({
      event: 'project.member.removed',
      details: { projectId: project.id, targetUserId: MEMBER },
    });
    await expect(
      ctx.remove.execute({ actorId: OWNER, projectId: project.id, userId: MEMBER, audit: AUDIT }),
    ).rejects.toBeInstanceOf(MemberNotFoundError);
    await expect(
      ctx.remove.execute({ actorId: OWNER, projectId: project.id, userId: OWNER, audit: AUDIT }),
    ).rejects.toBeInstanceOf(LastOwnerError);
  });

  it('quitar con el propio userId: member 403; owner con otro owner = abandonar (project.member.left)', async () => {
    const ctx = setup();
    const project = seed(ctx, {
      members: [
        { userId: OWNER, role: 'owner' },
        { userId: SECOND_OWNER, role: 'owner' },
        { userId: MEMBER, role: 'member' },
      ],
    });
    await expect(
      ctx.remove.execute({ actorId: MEMBER, projectId: project.id, userId: MEMBER, audit: AUDIT }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await ctx.remove.execute({ actorId: OWNER, projectId: project.id, userId: OWNER, audit: AUDIT });
    expect(ctx.events.events.at(-1)).toEqual({
      event: 'project.member.left',
      userId: OWNER,
      ...AUDIT,
      result: 'success',
      details: { projectId: project.id },
    });
  });

  it('abandonar: member 204 (también archivado), owner único 422, no miembro 404', async () => {
    const ctx = setup();
    const project = seed(ctx, { archived: true });
    await ctx.leave.execute({ actorId: MEMBER, projectId: project.id, audit: AUDIT });
    expect(eventNames(ctx)).toEqual(['project.member.left']);
    await expect(ctx.leave.execute({ actorId: OWNER, projectId: project.id, audit: AUDIT })).rejects.toBeInstanceOf(
      LastOwnerError,
    );
    await expect(ctx.leave.execute({ actorId: MEMBER, projectId: project.id, audit: AUDIT })).rejects.toBeInstanceOf(
      ProjectNotFoundError,
    );
  });
});
