import { ObjectId, type Db } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CreateProject } from '#src/modules/projects/application/CreateProject.js';
import { ProjectPresenter } from '#src/modules/projects/application/ProjectPresenter.js';
import { ProjectKeyTakenError, QuotaExceededError } from '#src/modules/projects/domain/errors.js';
import { PROJECT_QUOTA } from '#src/modules/projects/domain/Project.js';
import {
  LIST_SORT,
  MongoProjectRepository,
  type ProjectDocument,
} from '#src/modules/projects/infrastructure/persistence/MongoProjectRepository.js';
import { migratedDatabase, startMongo, type TestMongo } from '../../../../../test/support/mongo.js';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const userId = () => new ObjectId().toHexString();

let keySequence = 0;
const key = (): string => {
  keySequence += 1;
  let n = keySequence;
  let value = '';
  for (let i = 0; i < 6; i += 1) {
    value = String.fromCharCode(65 + (n % 26)) + value;
    n = Math.floor(n / 26);
  }
  return value;
};

interface PlanSummary {
  stages: string[];
  indexes: string[];
}

/** Etapas e índices del plan ganador (clásico o SBE). */
const summarize = (plan: unknown, summary: PlanSummary = { stages: [], indexes: [] }): PlanSummary => {
  if (Array.isArray(plan)) {
    plan.forEach((item) => summarize(item, summary));
  } else if (typeof plan === 'object' && plan !== null) {
    const node = plan as Record<string, unknown>;
    if (typeof node['stage'] === 'string') {
      summary.stages.push(node['stage']);
    }
    if (typeof node['indexName'] === 'string' && !summary.indexes.includes(node['indexName'])) {
      summary.indexes.push(node['indexName']);
    }
    Object.values(node).forEach((value) => summarize(value, summary));
  }
  return summary;
};

describe('MongoProjectRepository (mongod real con migraciones)', () => {
  let mongo: TestMongo;
  let db: Db;
  let repo: MongoProjectRepository;
  const presenter = new ProjectPresenter({
    findByIds: () => Promise.resolve([]),
    findIdByEmail: () => Promise.resolve(null),
  });

  beforeAll(async () => {
    mongo = await startMongo();
    db = await migratedDatabase(mongo);
    repo = new MongoProjectRepository(db);
  });

  afterAll(async () => {
    await mongo.stop();
  });

  const newProject = (createdBy: string, now = NOW) => ({
    key: key(),
    name: 'Proyecto',
    description: '',
    createdBy,
    now,
  });

  it('índice único de key: un duplicado da ProjectKeyTakenError, sin consulta previa', async () => {
    const owner = userId();
    const created = await repo.insert({ ...newProject(owner), key: 'UNICO' });
    await expect(repo.insert({ ...newProject(userId()), key: 'UNICO' })).rejects.toBeInstanceOf(ProjectKeyTakenError);
    expect(await db.collection('projects').countDocuments({ key: 'UNICO' })).toBe(1);
    expect(created.members).toEqual([{ userId: owner, role: 'owner' }]);
  });

  it('el documento guarda ObjectId en createdBy y members.userId, y el mapper no expone _id', async () => {
    const owner = userId();
    const created = await repo.insert(newProject(owner));
    const doc = await db.collection<ProjectDocument>('projects').findOne({ _id: new ObjectId(created.id) });
    expect(doc?.createdBy).toBeInstanceOf(ObjectId);
    expect(doc?.members[0]?.userId).toBeInstanceOf(ObjectId);
    expect(Object.keys(created).sort()).toEqual(
      ['archived', 'createdAt', 'createdBy', 'description', 'id', 'key', 'members', 'name', 'updatedAt'].sort(),
    );
  });

  it('findForMember: el proyecto solo para sus miembros; null para ajenos, inexistentes o IDs mal formados', async () => {
    const owner = userId();
    const created = await repo.insert(newProject(owner));
    expect((await repo.findForMember(created.id, owner))?.id).toBe(created.id);
    expect(await repo.findForMember(created.id, userId())).toBeNull();
    expect(await repo.findForMember(new ObjectId().toHexString(), owner)).toBeNull();
    expect(await repo.findForMember('no-es-un-id', owner)).toBeNull();
  });

  it('la consulta del guard usa un índice (_id_ o projects_members_userId), nunca COLLSCAN', async () => {
    const owner = new ObjectId();
    await db.collection('projects').insertMany(
      Array.from({ length: 200 }, (_, i) => ({
        key: `IX${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`,
        name: 'Índices',
        description: '',
        createdBy: owner,
        members: [{ userId: i % 2 === 0 ? owner : new ObjectId(), role: 'owner' }],
        archived: false,
        createdAt: NOW,
        updatedAt: NOW,
      })),
    );
    const target = await db.collection<ProjectDocument>('projects').findOne({ 'members.userId': owner });
    const explained = await db
      .collection<ProjectDocument>('projects')
      .find(MongoProjectRepository.memberFilter(target!._id, owner))
      .explain('queryPlanner');
    const plan = summarize((explained['queryPlanner'] as Record<string, unknown>)['winningPlan']);
    expect(plan.stages).not.toContain('COLLSCAN');
    expect(plan.indexes.some((name) => name === '_id_' || name === 'projects_members_userId')).toBe(true);

    const listed = await db
      .collection('projects')
      .find({ 'members.userId': owner })
      .sort(LIST_SORT)
      .explain('queryPlanner');
    const listPlan = summarize((listed['queryPlanner'] as Record<string, unknown>)['winningPlan']);
    expect(listPlan.stages).not.toContain('COLLSCAN');
    expect(listPlan.indexes).toEqual(['projects_members_userId']);
  });

  it('paginación estable: con createdAt empatados, recorre todo sin repetir ni perder (-createdAt, -_id)', async () => {
    const member = userId();
    const sameInstant = new Date('2026-12-07T00:00:00.000Z');
    const ids: string[] = [];
    for (let i = 0; i < 23; i += 1) {
      ids.push((await repo.insert(newProject(member, i < 15 ? sameInstant : new Date(sameInstant.getTime() + i)))).id);
    }
    const seen: string[] = [];
    for (let page = 1; page <= 5; page += 1) {
      const { items, total } = await repo.listForMember(member, { page, pageSize: 5 });
      expect(total).toBe(23);
      seen.push(...items.map((project) => project.id));
    }
    expect(seen).toHaveLength(23);
    expect(new Set(seen).size).toBe(23);
    // Los más recientes primero; con empate, el _id mayor primero.
    const expected = [...ids.slice(15).reverse(), ...ids.slice(0, 15).reverse()];
    expect(seen).toEqual(expected);
  });

  it('updateDetails y setArchived exigen owner y respetan el estado en el filtro', async () => {
    const owner = userId();
    const member = userId();
    const created = await repo.insert(newProject(owner));
    await db.collection('projects').updateOne({ _id: new ObjectId(created.id) }, {
      $push: { members: { userId: new ObjectId(member), role: 'member' } },
    } as never);
    const later = new Date(NOW.getTime() + 1000);
    expect(await repo.updateDetails(created.id, member, { name: 'X' }, later)).toBeNull();
    expect((await repo.updateDetails(created.id, owner, { description: 'Nueva' }, later))?.description).toBe('Nueva');
    expect(await repo.setArchived(created.id, member, true, later)).toBeNull();
    expect((await repo.setArchived(created.id, owner, true, later))?.archived).toBe(true);
    // Idempotente: el segundo no cambia nada.
    expect(await repo.setArchived(created.id, owner, true, new Date(later.getTime() + 1000))).toBeNull();
    // Archivado: la edición no casa.
    expect(await repo.updateDetails(created.id, owner, { name: 'Y' }, later)).toBeNull();
    const stored = await repo.findForMember(created.id, owner);
    expect(stored).toMatchObject({ name: 'Proyecto', description: 'Nueva', archived: true, updatedAt: later });
  });

  it('deleteCreated solo borra si coincide createdBy', async () => {
    const owner = userId();
    const created = await repo.insert(newProject(owner));
    await repo.deleteCreated(created.id, userId());
    expect(await repo.findForMember(created.id, owner)).not.toBeNull();
    await repo.deleteCreated(created.id, owner);
    expect(await repo.findForMember(created.id, owner)).toBeNull();
  });

  it('REQ-Z09 concurrente: con 45 pertenencias, 10 altas simultáneas nunca superan 50 (repetido)', async () => {
    for (let round = 0; round < 5; round += 1) {
      const actor = userId();
      for (let i = 0; i < PROJECT_QUOTA - 5; i += 1) {
        await repo.insert(newProject(actor));
      }
      const create = new CreateProject({ projects: repo, presenter, clock: { now: () => NOW } });
      const results = await Promise.allSettled(
        Array.from({ length: 10 }, () => create.execute({ actorId: actor, key: key(), name: 'Concurrente' })),
      );
      const created = results.filter((result) => result.status === 'fulfilled');
      const rejected = results.filter((result) => result.status === 'rejected');
      for (const result of rejected) {
        expect(result.reason).toBeInstanceOf(QuotaExceededError);
      }
      // Fallo seguro: pueden rechazarse de más, pero nunca quedan más de 50.
      const total = await repo.countForMember(actor);
      expect(total).toBeLessThanOrEqual(PROJECT_QUOTA);
      expect(total).toBe(PROJECT_QUOTA - 5 + created.length);
      // Sin concurrencia, la cuota se llena exactamente.
      let sequential = 0;
      for (let i = 0; i < 10; i += 1) {
        const ok = await create.execute({ actorId: actor, key: key(), name: 'Secuencial' }).then(
          () => true,
          (error: unknown) => {
            expect(error).toBeInstanceOf(QuotaExceededError);
            return false;
          },
        );
        sequential += ok ? 1 : 0;
      }
      expect(await repo.countForMember(actor)).toBe(PROJECT_QUOTA);
      expect(sequential).toBe(PROJECT_QUOTA - total);
    }
  }, 60_000);
});
