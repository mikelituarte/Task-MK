import { ObjectId, type Db, type Document, type Filter } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migratedDatabase, startMongo, type TestMongo } from '../support/mongo.js';

/**
 * V-12 (plan-backend §4.4, plan-infrastructure V-12): MongoDB 8 acepta `deletedAt: null`
 * como filtro parcial y el planificador usa esos índices cuando la consulta incluye
 * `deletedAt: null`. `$text` usa `tasks_text` con el prefijo `projectId`.
 */

interface PlanSummary {
  stages: string[];
  indexes: string[];
}

/** Recorre el plan ganador (clásico o SBE) y recoge sus etapas y los índices distintos que usa. */
const summarize = (plan: unknown, summary: PlanSummary = { stages: [], indexes: [] }): PlanSummary => {
  if (Array.isArray(plan)) {
    for (const item of plan) {
      summarize(item, summary);
    }
  } else if (typeof plan === 'object' && plan !== null) {
    const node = plan as Record<string, unknown>;
    if (typeof node['stage'] === 'string') {
      summary.stages.push(node['stage']);
    }
    if (typeof node['indexName'] === 'string') {
      if (!summary.indexes.includes(node['indexName'])) {
        summary.indexes.push(node['indexName']);
      }
    }
    for (const value of Object.values(node)) {
      summarize(value, summary);
    }
  }
  return summary;
};

const STATUSES = ['todo', 'in_progress', 'in_review', 'done', 'blocked'] as const;
const WORDS = ['informe', 'despliegue', 'error', 'diseño', 'pruebas', 'migración'] as const;

describe('V-12: índices parciales con deletedAt: null y búsqueda de texto', () => {
  let mongo: TestMongo;
  let db: Db;
  const projectId = new ObjectId();
  const otherProject = new ObjectId();
  const assignees = Array.from({ length: 10 }, () => new ObjectId());

  const winningPlan = async (filter: Filter<Document>): Promise<PlanSummary> => {
    const explained = await db.collection('tasks').find(filter).explain('queryPlanner');
    const planner = explained['queryPlanner'] as Record<string, unknown>;
    return summarize(planner['winningPlan']);
  };

  beforeAll(async () => {
    mongo = await startMongo();
    db = await migratedDatabase(mongo);
    const now = new Date();
    const tasks = [projectId, otherProject].flatMap((project, p) =>
      Array.from({ length: 300 }, (_, i) => ({
        projectId: project,
        code: `P${p}-${i + 1}`,
        title: `Tarea ${WORDS[i % WORDS.length]} ${i}`,
        description: i % 3 === 0 ? `Revisar el ${WORDS[(i + 1) % WORDS.length]}` : '',
        status: STATUSES[i % STATUSES.length],
        assigneeId: assignees[i % assignees.length] ?? null,
        deletedAt: i % 10 === 0 ? now : null,
        createdAt: now,
        updatedAt: now,
      })),
    );
    await db.collection('tasks').insertMany(tasks);
  });

  afterAll(async () => {
    await mongo.stop();
  });

  it('filtro por estado con deletedAt: null usa tasks_project_status', async () => {
    const filter = { projectId, status: 'todo', deletedAt: null };
    const plan = await winningPlan(filter);
    expect(plan.stages).toContain('IXSCAN');
    expect(plan.indexes).toEqual(['tasks_project_status']);
    // 300 tareas: 60 en `todo` (i % 5 = 0), de ellas 30 eliminadas (i % 10 = 0).
    expect(await db.collection('tasks').countDocuments(filter)).toBe(30);
  });

  it('filtro por asignado con deletedAt: null usa tasks_project_assignee', async () => {
    const plan = await winningPlan({ projectId, assigneeId: assignees[1], deletedAt: null });
    expect(plan.stages).toContain('IXSCAN');
    expect(plan.indexes).toEqual(['tasks_project_assignee']);
  });

  it('$text con projectId y deletedAt: null usa tasks_text', async () => {
    const filter = { projectId, deletedAt: null, $text: { $search: 'informe' } };
    const plan = await winningPlan(filter);
    expect(plan.stages).toContain('TEXT_MATCH');
    expect(plan.indexes).toEqual(['tasks_text']);
    const found = await db.collection('tasks').find(filter).toArray();
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((task) => task['deletedAt'] === null && projectId.equals(task['projectId'] as ObjectId))).toBe(
      true,
    );
  });

  it('el índice de texto usa la lematización en español (D-26)', async () => {
    // «despliegues» encuentra «despliegue» solo con el stemmer de español.
    const filter = { projectId, deletedAt: null, $text: { $search: 'despliegues' } };
    expect(await db.collection('tasks').countDocuments(filter)).toBeGreaterThan(0);
  });

  it('sin deletedAt: null no puede usar los índices parciales', async () => {
    const plan = await winningPlan({ projectId, status: 'todo' });
    expect(plan.indexes).not.toContain('tasks_project_status');
    expect(plan.indexes).not.toContain('tasks_project_assignee');
  });

  it('$text sin el prefijo projectId se rechaza: el índice exige igualdad en projectId', async () => {
    await expect(
      db
        .collection('tasks')
        .find({ deletedAt: null, $text: { $search: 'informe' } })
        .toArray(),
    ).rejects.toThrow();
  });
});
