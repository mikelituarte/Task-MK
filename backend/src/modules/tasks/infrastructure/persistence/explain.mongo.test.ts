import { ObjectId, type Db, type Document } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEFAULT_TASK_SORT, type TaskFilters, type TaskSort } from '#src/modules/tasks/domain/ports.js';
import { TASK_PRIORITIES, TASK_STATUSES } from '#src/modules/tasks/domain/Task.js';
import {
  listFilter,
  notDeleted,
  sortStages,
  type TaskDocument,
} from '#src/modules/tasks/infrastructure/persistence/MongoTaskRepository.js';
import { migratedDatabase, startMongo, type TestMongo } from '../../../../../test/support/mongo.js';

/**
 * `explain` de las consultas reales de `ListTasks` y de `TaskAccessGuard` (plan-backend F7;
 * cierra `plan-infrastructure` V-12 junto con `test/migrations/explain.test.ts`). Se construyen
 * con las mismas funciones que usa el repositorio. Ninguna hace `COLLSCAN`.
 */

interface PlanSummary {
  stages: string[];
  indexes: string[];
}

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
    // Solo el plan ganador: los rechazados pueden contener cualquier cosa.
    Object.entries(node)
      .filter(([key]) => key !== 'rejectedPlans')
      .forEach(([, value]) => summarize(value, summary));
  }
  return summary;
};

const WORDS = ['informe', 'despliegue', 'error', 'diseño', 'pruebas', 'migración'] as const;

describe('explain de ListTasks y del guard (V-12)', () => {
  let mongo: TestMongo;
  let db: Db;
  const projectId = new ObjectId();
  const assignees = Array.from({ length: 10 }, () => new ObjectId());
  const someTask = new ObjectId();

  beforeAll(async () => {
    mongo = await startMongo({ args: ['--noscripting'] });
    db = await migratedDatabase(mongo);
    const now = new Date('2026-12-06T10:00:00.000Z');
    const projects = [projectId, new ObjectId(), new ObjectId()];
    const docs = projects.flatMap((project, p) =>
      Array.from({ length: 400 }, (_, i) => ({
        _id: p === 0 && i === 0 ? someTask : new ObjectId(),
        projectId: project,
        code: `P${p}-${i + 1}`,
        title: `Tarea ${WORDS[i % WORDS.length]} ${i}`,
        description: i % 3 === 0 ? `Revisar el ${WORDS[(i + 1) % WORDS.length]}` : '',
        status: TASK_STATUSES[i % 5],
        priority: TASK_PRIORITIES[i % 4],
        type: 'chore',
        assigneeId: i % 4 === 0 ? null : (assignees[i % 10] ?? null),
        reporterId: assignees[0],
        dueDate: i % 2 === 0 ? null : new Date(now.getTime() + i * 86_400_000),
        estimate: null,
        deletedAt: i % 10 === 0 && i > 0 ? now : null,
        deletedBy: null,
        createdAt: new Date(now.getTime() + i * 1000),
        updatedAt: now,
      })),
    );
    await db.collection('tasks').insertMany(docs);
  });

  afterAll(async () => {
    await mongo.stop();
  });

  const pipelineFor = (filters: TaskFilters, sort: TaskSort = DEFAULT_TASK_SORT): Document[] => {
    const match = listFilter(projectId, { filters, sort, page: { page: 1, pageSize: 20 } });
    if (match === null) {
      throw new Error('filtro vacío');
    }
    return [{ $match: match }, ...sortStages(sort), { $skip: 0 }, { $limit: 20 }];
  };

  const explainList = async (filters: TaskFilters, sort?: TaskSort): Promise<PlanSummary> =>
    summarize(await db.collection('tasks').aggregate(pipelineFor(filters, sort)).explain('queryPlanner'));

  const explainCount = async (filters: TaskFilters): Promise<PlanSummary> => {
    const match = listFilter(projectId, { filters, sort: DEFAULT_TASK_SORT, page: { page: 1, pageSize: 20 } });
    return summarize(
      await db
        .collection('tasks')
        .aggregate([{ $match: match }, { $group: { _id: 1, n: { $sum: 1 } } }])
        .explain('queryPlanner'),
    );
  };

  it.each([
    ['sin filtros', {}, ['tasks_project_status', 'tasks_project_assignee']],
    ['por status', { status: 'todo' as const }, ['tasks_project_status']],
    ['por assigneeId', { assigneeId: '' }, ['tasks_project_assignee']],
    ['con q', { q: 'informe' }, ['tasks_text']],
  ])('listado %s: IXSCAN sobre un índice de tasks, sin COLLSCAN', async (_label, filters, expected) => {
    const resolved: TaskFilters = 'assigneeId' in filters ? { assigneeId: assignees[1]!.toHexString() } : filters;
    for (const sort of [
      DEFAULT_TASK_SORT,
      { field: 'priority', direction: 'asc' } as const,
      { field: 'dueDate', direction: 'desc' } as const,
    ]) {
      const plan = await explainList(resolved, sort);
      expect(plan.stages).not.toContain('COLLSCAN');
      expect(plan.indexes.length).toBeGreaterThan(0);
      expect(expected).toContain(plan.indexes[0]);
    }
    const count = await explainCount(resolved);
    expect(count.stages).not.toContain('COLLSCAN');
    expect(expected).toContain(count.indexes[0]);
  });

  it('la búsqueda $text usa tasks_text con el prefijo projectId', async () => {
    const plan = await explainList({ q: 'despliegues', status: 'todo' });
    expect(plan.stages).toContain('TEXT_MATCH');
    expect(plan.indexes).toEqual(['tasks_text']);
  });

  it('el guard lee la tarea por _id (con deletedAt: null) sin COLLSCAN', async () => {
    const explained = await db
      .collection<TaskDocument>('tasks')
      .find(notDeleted({ _id: someTask }))
      .explain('queryPlanner');
    const plan = summarize((explained['queryPlanner'] as Document)['winningPlan']);
    expect(plan.stages).not.toContain('COLLSCAN');
    expect(plan.stages.some((stage) => stage === 'IDHACK' || stage === 'EXPRESS_IXSCAN' || stage === 'IXSCAN')).toBe(
      true,
    );
  });

  it('la pertenencia del guard (projects: _id y members.userId) no hace COLLSCAN', async () => {
    const explained = await db
      .collection('projects')
      .find({ _id: projectId, 'members.userId': assignees[0] })
      .explain('queryPlanner');
    const plan = summarize((explained['queryPlanner'] as Document)['winningPlan']);
    expect(plan.stages).not.toContain('COLLSCAN');
  });

  it('la cuota cuenta por tasks_project_code_unique (incluye eliminadas, D-25)', async () => {
    const explained = await db.command({
      explain: { count: 'tasks', query: { projectId } },
      verbosity: 'queryPlanner',
    });
    const plan = summarize((explained['queryPlanner'] as Document)['winningPlan']);
    expect(plan.stages).not.toContain('COLLSCAN');
    expect(plan.indexes).toEqual(['tasks_project_code_unique']);
    expect(await db.collection('tasks').countDocuments({ projectId })).toBe(400);
  });
});
