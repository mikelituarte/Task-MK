import { ObjectId, type Db, type Document } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AcceptInvitation } from '#src/modules/projects/application/MyInvitations.js';
import { ProjectPresenter } from '#src/modules/projects/application/ProjectPresenter.js';
import { invitationExpiry } from '#src/modules/projects/domain/ProjectInvitation.js';
import type { ProjectRole } from '#src/modules/projects/domain/Project.js';
import { InMemoryUserDirectory } from '#src/modules/projects/infrastructure/persistence/InMemoryUserDirectory.js';
import {
  INVITATION_SORT,
  MongoInvitationRepository,
} from '#src/modules/projects/infrastructure/persistence/MongoInvitationRepository.js';
import { MongoProjectRepository } from '#src/modules/projects/infrastructure/persistence/MongoProjectRepository.js';
import { RecordingSecurityEvents } from '../../../../../test/support/app.js';
import { migratedDatabase, startMongo, type TestMongo } from '../../../../../test/support/mongo.js';

/**
 * Integración y concurrencia de BE-F6 contra `mongod` real, arrancado con `--noscripting` como
 * en producción: el `$expr` del último `owner` no depende de JavaScript de servidor (§4.5).
 */

const NOW = new Date('2026-12-06T10:00:00.000Z');
const LATER = new Date(NOW.getTime() + 15 * 86_400_000);
const REPEAT = 8;
const id = () => new ObjectId().toHexString();
const clock = { now: () => NOW };

let keySequence = 0;
const key = (): string => {
  keySequence += 1;
  let n = keySequence + 100_000;
  let value = '';
  for (let i = 0; i < 6; i += 1) {
    value = String.fromCharCode(65 + (n % 26)) + value;
    n = Math.floor(n / 26);
  }
  return value;
};

/** Etapas del plan ganador, recorriendo el árbol (clásico o SBE). */
const stagesOf = (plan: unknown, stages: string[] = []): string[] => {
  if (Array.isArray(plan)) {
    plan.forEach((item) => stagesOf(item, stages));
  } else if (typeof plan === 'object' && plan !== null) {
    const node = plan as Record<string, unknown>;
    if (typeof node['stage'] === 'string') {
      stages.push(node['stage']);
    }
    Object.values(node).forEach((value) => stagesOf(value, stages));
  }
  return stages;
};

describe('invitaciones y miembros (mongod real, --noscripting)', () => {
  let mongo: TestMongo;
  let db: Db;
  let projects: MongoProjectRepository;
  let invitations: MongoInvitationRepository;

  beforeAll(async () => {
    mongo = await startMongo({ args: ['--noscripting'] });
    db = await migratedDatabase(mongo);
    projects = new MongoProjectRepository(db);
    invitations = new MongoInvitationRepository(db);
  });

  afterAll(async () => {
    await mongo.stop();
  });

  /** Proyecto con sus miembros, insertado directamente. */
  const insertProject = async (
    members: readonly { userId: string; role: ProjectRole }[],
    archived = false,
    name = 'Proyecto',
  ): Promise<string> => {
    const result = await db.collection('projects').insertOne({
      key: key(),
      name,
      description: '',
      createdBy: new ObjectId(members[0]!.userId),
      members: members.map((member) => ({ userId: new ObjectId(member.userId), role: member.role })),
      archived,
      createdAt: NOW,
      updatedAt: NOW,
    });
    return result.insertedId.toHexString();
  };

  const membersOf = async (projectId: string) =>
    ((await db.collection('projects').findOne({ _id: new ObjectId(projectId) }))?.['members'] ?? []) as {
      userId: ObjectId;
      role: ProjectRole;
    }[];

  const pending = (projectId: string, email: string, invitedBy: string, expiresAt = invitationExpiry(NOW)) =>
    invitations.upsertPending({ projectId, email, role: 'member', invitedBy, expiresAt });

  describe('MongoInvitationRepository', () => {
    it('upsert: documento con ObjectId y solo los campos de §4.2; reinvitar mantiene el _id y renueva', async () => {
      const owner = id();
      const projectId = await insertProject([{ userId: owner, role: 'owner' }]);
      const first = await pending(projectId, 'uno@example.com', owner);
      expect(first.created).toBe(true);
      const doc = await db.collection('project_invitations').findOne({ _id: new ObjectId(first.invitation.id) });
      expect(Object.keys(doc ?? {}).sort()).toEqual(
        ['_id', 'email', 'expiresAt', 'invitedBy', 'projectId', 'role', 'status'].sort(),
      );
      expect(doc?.['projectId']).toBeInstanceOf(ObjectId);
      expect(doc?.['invitedBy']).toBeInstanceOf(ObjectId);

      const otherOwner = id();
      const renewed = await invitations.upsertPending({
        projectId,
        email: 'uno@example.com',
        role: 'owner',
        invitedBy: otherOwner,
        expiresAt: invitationExpiry(LATER),
      });
      expect(renewed.created).toBe(false);
      expect(renewed.invitation).toMatchObject({
        id: first.invitation.id,
        role: 'owner',
        invitedBy: otherOwner,
        expiresAt: invitationExpiry(LATER),
      });
    });

    it('dos invitaciones simultáneas al mismo email dejan una sola pending (repetido)', async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        const owner = id();
        const projectId = await insertProject([{ userId: owner, role: 'owner' }]);
        const results = await Promise.all(
          Array.from({ length: 4 }, () => pending(projectId, 'mismo@example.com', owner)),
        );
        expect(new Set(results.map((result) => result.invitation.id)).size).toBe(1);
        expect(
          await db
            .collection('project_invitations')
            .countDocuments({ projectId: new ObjectId(projectId), status: 'pending' }),
        ).toBe(1);
      }
    });

    it('las consultas de vigentes filtran expiresAt aunque el TTL no haya borrado aún', async () => {
      const owner = id();
      const projectId = await insertProject([{ userId: owner, role: 'owner' }]);
      const { invitation } = await pending(projectId, 'caduca@example.com', owner);
      const page = { page: 1, pageSize: 20 };
      expect((await invitations.listOpenForProject(projectId, NOW, page)).total).toBe(1);
      expect((await invitations.listOpenForProject(projectId, LATER, page)).total).toBe(0);
      expect((await invitations.listOpenForInvitee('caduca@example.com', LATER, page)).total).toBe(0);
      expect(await invitations.findOpenForInvitee(invitation.id, 'caduca@example.com', LATER)).toBeNull();
      expect(await invitations.respond(invitation.id, 'caduca@example.com', 'declined', LATER)).toBeNull();
      expect(await invitations.cancelOpen(invitation.id, projectId, LATER)).toBeNull();
    });

    it('cancelar busca la invitación dentro del proyecto; otro proyecto o ID mal formado: null', async () => {
      const owner = id();
      const projectId = await insertProject([{ userId: owner, role: 'owner' }]);
      const otherId = await insertProject([{ userId: owner, role: 'owner' }]);
      const { invitation } = await pending(projectId, 'cancel@example.com', owner);
      expect(await invitations.cancelOpen(invitation.id, otherId, NOW)).toBeNull();
      expect(await invitations.cancelOpen('no-es-un-id', projectId, NOW)).toBeNull();
      expect((await invitations.cancelOpen(invitation.id, projectId, NOW))?.status).toBe('cancelled');
      // Tras cancelar, el mismo email puede volver a invitarse (índice parcial `pending`).
      expect((await pending(projectId, 'cancel@example.com', owner)).created).toBe(true);
    });

    it('respond solo casa con el email del invitado', async () => {
      const owner = id();
      const projectId = await insertProject([{ userId: owner, role: 'owner' }]);
      const { invitation } = await pending(projectId, 'invitado@example.com', owner);
      expect(await invitations.respond(invitation.id, 'otro@example.com', 'accepted', NOW)).toBeNull();
      expect((await invitations.respond(invitation.id, 'invitado@example.com', 'declined', NOW))?.status).toBe(
        'declined',
      );
    });

    it('listOpenForInvitee: nombre del proyecto por lote, -expiresAt/-_id, total y paginación', async () => {
      const owner = id();
      const email = `lista-${id()}@example.com`;
      const names = ['Alfa', 'Beta', 'Gamma'];
      for (const [index, name] of names.entries()) {
        const projectId = await insertProject([{ userId: owner, role: 'owner' }], index === 1, name);
        await pending(projectId, email, owner, new Date(invitationExpiry(NOW).getTime() + index * 1000));
      }
      const first = await invitations.listOpenForInvitee(email, NOW, { page: 1, pageSize: 2 });
      const second = await invitations.listOpenForInvitee(email, NOW, { page: 2, pageSize: 2 });
      expect(first.total).toBe(3);
      expect([...first.items, ...second.items].map((item) => item.projectName)).toEqual(['Gamma', 'Beta', 'Alfa']);
    });

    it('las consultas de invitaciones usan sus índices (sin COLLSCAN)', async () => {
      const collection = db.collection('project_invitations');
      const projectId = new ObjectId();
      const queries: [string, Document, Document?][] = [
        ['upsert', { projectId, email: 'x@example.com', status: 'pending' }],
        ['proyecto', { projectId, status: 'pending', expiresAt: { $gt: NOW } }, INVITATION_SORT],
        ['invitado', { email: 'x@example.com', status: 'pending', expiresAt: { $gt: NOW } }, INVITATION_SORT],
        ['cancelar', { _id: new ObjectId(), projectId, status: 'pending', expiresAt: { $gt: NOW } }],
        ['responder', { _id: new ObjectId(), email: 'x@example.com', status: 'pending', expiresAt: { $gt: NOW } }],
      ];
      for (const [name, filter, sort] of queries) {
        const cursor = collection.find(filter);
        const explained = await (sort === undefined ? cursor : cursor.sort(sort)).explain('queryPlanner');
        const stages = stagesOf((explained['queryPlanner'] as Record<string, unknown>)['winningPlan']);
        expect(stages, name).not.toContain('COLLSCAN');
        expect(
          stages.some((stage) => stage === 'IXSCAN' || stage === 'IDHACK' || stage === 'EXPRESS_IXSCAN'),
          name,
        ).toBe(true);
      }
    });
  });

  describe('MongoProjectRepository: aceptar y último owner', () => {
    it('joinFromInvitation: joined, already-member (sin duplicar), archived y quota', async () => {
      const owner = id();
      const user = id();
      const projectId = await insertProject([{ userId: owner, role: 'owner' }]);
      expect((await projects.joinFromInvitation(projectId, user, 'member', 100, NOW)).outcome).toBe('joined');
      const again = await projects.joinFromInvitation(projectId, user, 'owner', 100, NOW);
      expect(again.outcome).toBe('already-member');
      expect((await membersOf(projectId)).filter((member) => member.userId.toHexString() === user)).toEqual([
        { userId: new ObjectId(user), role: 'member' },
      ]);
      const archivedId = await insertProject([{ userId: owner, role: 'owner' }], true);
      expect(await projects.joinFromInvitation(archivedId, user, 'member', 100, NOW)).toEqual({ outcome: 'archived' });
      expect(await projects.joinFromInvitation(projectId, id(), 'member', 2, NOW)).toEqual({ outcome: 'quota' });
      expect(await projects.joinFromInvitation(new ObjectId().toHexString(), user, 'member', 100, NOW)).toEqual({
        outcome: 'not-found',
      });
    });

    it('cuota atómica: con 99 miembros, 6 aceptaciones simultáneas dejan exactamente 100 (repetido)', async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        const members = Array.from({ length: 99 }, (_, index): { userId: string; role: ProjectRole } => ({
          userId: id(),
          role: index === 0 ? 'owner' : 'member',
        }));
        const projectId = await insertProject(members);
        const outcomes = await Promise.all(
          Array.from({ length: 6 }, () => projects.joinFromInvitation(projectId, id(), 'member', 100, NOW)),
        );
        expect(outcomes.filter((outcome) => outcome.outcome === 'joined')).toHaveLength(1);
        expect(outcomes.filter((outcome) => outcome.outcome === 'quota')).toHaveLength(5);
        expect(await membersOf(projectId)).toHaveLength(100);
      }
    });

    it('REQ-Z05: dos owners degradándose mutuamente a la vez no dejan el proyecto sin owner (repetido)', async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        const [a, b] = [id(), id()];
        const projectId = await insertProject([
          { userId: a, role: 'owner' },
          { userId: b, role: 'owner' },
        ]);
        await Promise.all([
          projects.changeMemberRole(projectId, a, b, 'member', NOW),
          projects.changeMemberRole(projectId, b, a, 'member', NOW),
        ]);
        expect((await membersOf(projectId)).filter((member) => member.role === 'owner')).toHaveLength(1);
      }
    });

    it('REQ-Z05: dos expulsiones mutuas simultáneas dejan un owner (repetido)', async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        const [a, b] = [id(), id()];
        const projectId = await insertProject([
          { userId: a, role: 'owner' },
          { userId: b, role: 'owner' },
        ]);
        const results = await Promise.all([
          projects.removeMember(projectId, a, b, NOW),
          projects.removeMember(projectId, b, a, NOW),
        ]);
        expect(results.filter(Boolean)).toHaveLength(1);
        const members = await membersOf(projectId);
        expect(members).toHaveLength(1);
        expect(members[0]?.role).toBe('owner');
      }
    });

    it('REQ-Z05: degradar y abandonar a la vez dejan un owner (repetido)', async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        const [a, b] = [id(), id()];
        const projectId = await insertProject([
          { userId: a, role: 'owner' },
          { userId: b, role: 'owner' },
        ]);
        await Promise.all([
          projects.changeMemberRole(projectId, a, b, 'member', NOW),
          projects.removeMember(projectId, a, a, NOW),
        ]);
        expect((await membersOf(projectId)).filter((member) => member.role === 'owner')).toHaveLength(1);
      }
    });

    it('el último owner no se degrada ni se quita; un member sí sale; un no owner no quita a otros', async () => {
      const [owner, member, outsider] = [id(), id(), id()];
      const projectId = await insertProject([
        { userId: owner, role: 'owner' },
        { userId: member, role: 'member' },
      ]);
      expect(await projects.changeMemberRole(projectId, owner, owner, 'member', NOW)).toBeNull();
      expect(await projects.removeMember(projectId, owner, owner, NOW)).toBe(false);
      expect(await projects.removeMember(projectId, member, owner, NOW)).toBe(false);
      expect(await projects.removeMember(projectId, outsider, outsider, NOW)).toBe(false);
      expect(await projects.changeMemberRole(projectId, member, member, 'owner', NOW)).toBeNull();
      const archivedId = await insertProject(
        [
          { userId: owner, role: 'owner' },
          { userId: member, role: 'member' },
        ],
        true,
      );
      expect(await projects.changeMemberRole(archivedId, owner, member, 'owner', NOW)).toBeNull();
      expect(await projects.removeMember(archivedId, member, member, NOW)).toBe(true);
      expect(await membersOf(archivedId)).toEqual([{ userId: new ObjectId(owner), role: 'owner' }]);
    });
  });

  describe('AcceptInvitation con los repositorios Mongo (§4.5)', () => {
    const setup = () => {
      const directory = new InMemoryUserDirectory();
      const owner = directory.add({ id: id(), name: 'Owner', email: `owner-${id()}@example.com` });
      const invitee = directory.add({ id: id(), name: 'Invitado', email: `invitado-${id()}@example.com` });
      const deps = {
        invitations,
        projects,
        directory,
        presenter: new ProjectPresenter(directory),
        events: new RecordingSecurityEvents(),
        clock,
      };
      return { owner, invitee, deps, accept: new AcceptInvitation(deps) };
    };

    it('aceptar dos veces en paralelo no duplica al miembro (repetido)', async () => {
      for (let round = 0; round < REPEAT; round += 1) {
        const { owner, invitee, deps, accept } = setup();
        const projectId = await insertProject([{ userId: owner.id, role: 'owner' }]);
        const { invitation } = await pending(projectId, invitee.email, owner.id);
        const results = await Promise.allSettled(
          Array.from({ length: 3 }, () =>
            accept.execute({ actorId: invitee.id, invitationId: invitation.id, audit: { ip: null, requestId: null } }),
          ),
        );
        expect(results.some((result) => result.status === 'fulfilled')).toBe(true);
        const members = await membersOf(projectId);
        expect(members.filter((member) => member.userId.toHexString() === invitee.id)).toHaveLength(1);
        expect(deps.events.events.filter((event) => event.event === 'project.invitation.accepted')).toHaveLength(1);
        expect(
          (await db.collection('project_invitations').findOne({ _id: new ObjectId(invitation.id) }))?.['status'],
        ).toBe('accepted');
      }
    });

    it('el fallo simulado del paso 2 se completa al repetir', async () => {
      const { owner, invitee, deps } = setup();
      const projectId = await insertProject([{ userId: owner.id, role: 'owner' }]);
      const { invitation } = await pending(projectId, invitee.email, owner.id);
      const failing = new AcceptInvitation({
        ...deps,
        invitations: Object.assign(Object.create(invitations) as MongoInvitationRepository, {
          respond: () => Promise.reject(new Error('fallo simulado del paso 2')),
        }),
      });
      const input = { actorId: invitee.id, invitationId: invitation.id, audit: { ip: null, requestId: null } };
      await expect(failing.execute(input)).rejects.toThrow('fallo simulado');
      expect((await membersOf(projectId)).map((member) => member.userId.toHexString())).toContain(invitee.id);
      expect(
        (await db.collection('project_invitations').findOne({ _id: new ObjectId(invitation.id) }))?.['status'],
      ).toBe('pending');
      const view = await new AcceptInvitation(deps).execute(input);
      expect(view.project.members.filter((member) => member.userId === invitee.id)).toHaveLength(1);
      expect(
        (await db.collection('project_invitations').findOne({ _id: new ObjectId(invitation.id) }))?.['status'],
      ).toBe('accepted');
    });
  });
});
