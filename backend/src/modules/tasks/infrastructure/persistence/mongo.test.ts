import { ObjectId, type Db } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { UnscopedTaskLookup } from '#src/modules/tasks/application/access/UnscopedTaskLookup.js';
import { CreateTask } from '#src/modules/tasks/application/CreateTask.js';
import { DeleteTask } from '#src/modules/tasks/application/DeleteTask.js';
import { TaskAccessGuard } from '#src/modules/tasks/application/TaskAccessGuard.js';
import { UpdateTask } from '#src/modules/tasks/application/UpdateTask.js';
import { TaskNotFoundError } from '#src/modules/tasks/domain/errors.js';
import {
  DEFAULT_TASK_SORT,
  TASK_SORT_FIELDS,
  type TaskListQuery,
  type TaskRepository,
  type TaskSort,
} from '#src/modules/tasks/domain/ports.js';
import {
  Task,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from '#src/modules/tasks/domain/Task.js';
import { InMemoryProjectMembershipChecker } from '#src/modules/tasks/infrastructure/persistence/InMemoryProjectMembershipChecker.js';
import { InMemoryTaskRepository } from '#src/modules/tasks/infrastructure/persistence/InMemoryTaskRepository.js';
import { MongoTaskCodeSequence } from '#src/modules/tasks/infrastructure/persistence/MongoTaskCodeSequence.js';
import {
  literalTextSearch,
  MongoTaskRepository,
  MongoUnscopedTaskLookup,
  type TaskDocument,
} from '#src/modules/tasks/infrastructure/persistence/MongoTaskRepository.js';
import { RecordingSecurityEvents } from '../../../../../test/support/app.js';
import { MutableClock } from '../../../../../test/support/auth.js';
import { migratedDatabase, startMongo, type TestMongo } from '../../../../../test/support/mongo.js';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const AUDIT = { ip: '203.0.113.9', requestId: 'req-mongo' };
const id = () => new ObjectId().toHexString();
/** Repeticiones de cada prueba de concurrencia (plan-backend §7). */
const ROUNDS = 5;

const newTask = (projectId: string, overrides: Partial<Parameters<typeof Task.create>[0]> = {}) =>
  Task.create({
    id: id(),
    projectId,
    code: `T-${new ObjectId().toHexString()}`,
    title: 'Tarea de integración',
    type: 'chore',
    reporterId: id(),
    now: NOW,
    ...overrides,
  });

const query = (overrides: Partial<TaskListQuery> = {}): TaskListQuery => ({
  filters: {},
  sort: DEFAULT_TASK_SORT,
  page: { page: 1, pageSize: 100 },
  ...overrides,
});

describe('MongoTaskRepository (mongod real con migraciones)', () => {
  let mongo: TestMongo;
  let db: Db;

  beforeAll(async () => {
    mongo = await startMongo({ args: ['--noscripting'] });
    db = await migratedDatabase(mongo);
  });

  afterAll(async () => {
    await mongo.stop();
  });

  /**
   * REQ-Z07: con tareas eliminadas presentes, **ningún** método del repositorio (Mongo e
   * InMemory) las devuelve ni las modifica. `insert` no lee; `countForQuota` es la excepción
   * documentada (D-25): las cuenta, sin devolverlas ni modificarlas.
   */
  describe.each<[string, () => { repo: TaskRepository; lookup: UnscopedTaskLookup }]>([
    [
      'Mongo',
      () => ({
        repo: new MongoTaskRepository(db),
        lookup: new MongoUnscopedTaskLookup(db),
      }),
    ],
    [
      'InMemory',
      () => {
        const repo = new InMemoryTaskRepository();
        return { repo, lookup: repo };
      },
    ],
  ])('REQ-Z07 con %s: ningún método devuelve ni modifica eliminadas', (_name, build) => {
    const METHODS: readonly string[] = ['insert', 'list', 'saveChanges', 'saveStatus', 'markDeleted', 'countForQuota'];
    /** Ayudantes privados, de siembra (`add`) o el método del guard, probado aparte. */
    const NOT_PORT = new Set(['constructor', 'conditionalSet', 'notDeleted', 'add', 'findNotDeletedById']);

    it('recorre todos los métodos del puerto (un método nuevo hace fallar el test) y el del guard', async () => {
      const { repo, lookup } = build();
      expect(
        Object.getOwnPropertyNames(Object.getPrototypeOf(repo))
          .filter((name) => !NOT_PORT.has(name))
          .sort(),
      ).toEqual([...METHODS].sort());
      const projectId = id();
      const deletedBy = id();
      const alive = newTask(projectId, { title: 'Informe vivo', assigneeId: deletedBy });
      const deleted = newTask(projectId, { title: 'Informe borrado', assigneeId: deletedBy });
      await repo.insert(alive);
      await repo.insert(deleted);
      expect(await repo.markDeleted(deleted, deletedBy, NOW)).toBe(true);
      const before = deleted.snapshot();

      expect(await lookup.findNotDeletedById(deleted.id)).toBeNull();
      for (const filters of [{}, { status: 'todo' as const }, { assigneeId: deletedBy }, { q: 'informe' }]) {
        for (const field of TASK_SORT_FIELDS) {
          const { items, total } = await repo.list(projectId, query({ filters, sort: { field, direction: 'asc' } }));
          expect(items.map((task) => task.id)).toEqual([alive.id]);
          expect(total).toBe(1);
        }
      }
      deleted.edit({ title: 'Resucitada' }, new Date(NOW.getTime() + 1000));
      expect(await repo.saveChanges(deleted, ['title'])).toBeNull();
      deleted.changeStatus('done', new Date(NOW.getTime() + 1000));
      expect(await repo.saveStatus(deleted)).toBeNull();
      expect(await repo.markDeleted(deleted, id(), new Date(NOW.getTime() + 2000))).toBe(false);
      expect(await repo.countForQuota(projectId)).toBe(2);

      // Nada ha cambiado en la eliminada: ni campos, ni deletedAt, ni deletedBy.
      if (repo instanceof MongoTaskRepository) {
        const doc = await db.collection<TaskDocument>('tasks').findOne({ _id: new ObjectId(deleted.id) });
        expect(doc).toMatchObject({
          title: before.title,
          status: 'todo',
          deletedAt: NOW,
          deletedBy: new ObjectId(deletedBy),
        });
      } else if (repo instanceof InMemoryTaskRepository) {
        expect(repo.stored.get(deleted.id)).toMatchObject({ task: before, deletedAt: NOW, deletedBy });
      }
    });
  });

  it('guarda los vacíos explícitamente como null (D-17, §4.1) y deletedAt/deletedBy a null', async () => {
    const repo = new MongoTaskRepository(db);
    const task = newTask(id());
    await repo.insert(task);
    const doc = await db.collection('tasks').findOne({ _id: new ObjectId(task.id) });
    expect(doc).toMatchObject({
      description: '',
      assigneeId: null,
      dueDate: null,
      estimate: null,
      deletedAt: null,
      deletedBy: null,
    });
  });

  it('saveChanges y saveStatus solo escriben sus campos: un cambio de estado no pisa una edición', async () => {
    const repo = new MongoTaskRepository(db);
    const lookup = new MongoUnscopedTaskLookup(db);
    const task = newTask(id());
    await repo.insert(task);
    const forEdit = (await lookup.findNotDeletedById(task.id))!;
    const forStatus = (await lookup.findNotDeletedById(task.id))!;
    forEdit.edit({ title: 'Editada' }, new Date(NOW.getTime() + 1000));
    forStatus.changeStatus('in_progress', new Date(NOW.getTime() + 2000));
    await repo.saveChanges(forEdit, ['title']);
    const saved = await repo.saveStatus(forStatus);
    expect(saved?.snapshot()).toMatchObject({ title: 'Editada', status: 'in_progress' });
  });

  describe('contador de code (§4.5)', () => {
    it('altas concurrentes en un proyecto sin contador y con contador: sin duplicados', async () => {
      const sequence = new MongoTaskCodeSequence(db);
      for (let round = 0; round < ROUNDS; round += 1) {
        const projectId = id();
        const first = await Promise.all(Array.from({ length: 20 }, () => sequence.next(projectId)));
        expect(new Set(first).size).toBe(20);
        const second = await Promise.all(Array.from({ length: 20 }, () => sequence.next(projectId)));
        expect([...first, ...second].sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
      }
    });

    it('una colisión del upsert se reintenta una vez', async () => {
      const sequence = new MongoTaskCodeSequence(db);
      const spy = vi
        .spyOn(sequence as unknown as { increment: () => Promise<number> }, 'increment')
        .mockRejectedValueOnce(Object.assign(new Error('E11000'), { code: 11000 }));
      expect(await sequence.next(id())).toBe(1);
      expect(spy).toHaveBeenCalledTimes(2);
    });
  });

  describe('casos de uso contra mongod', () => {
    const OWNER = id();
    const MEMBER = id();

    const useCases = (projectId: string, key = 'WEB') => {
      const memberships = new InMemoryProjectMembershipChecker();
      memberships.addProject(projectId, key, { [OWNER]: 'owner', [MEMBER]: 'member' });
      const tasks = new MongoTaskRepository(db);
      const clock = new MutableClock();
      const guard = new TaskAccessGuard(new MongoUnscopedTaskLookup(db), memberships, new RecordingSecurityEvents());
      return {
        create: new CreateTask({
          guard,
          tasks,
          sequence: new MongoTaskCodeSequence(db),
          memberships,
          ids: { generate: id },
          clock,
        }),
        update: new UpdateTask({ guard, tasks, memberships, clock }),
        remove: new DeleteTask({ guard, tasks, events: new RecordingSecurityEvents(), clock }),
      };
    };

    it('creación concurrente: code secuenciales sin duplicados; borrar no libera el code', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const projectId = id();
        const { create, remove } = useCases(projectId);
        const created = await Promise.all(
          Array.from({ length: 15 }, () =>
            create.execute({ actorId: MEMBER, projectId, title: 'Concurrente', type: 'bug' }),
          ),
        );
        const codes = created.map((task) => task.snapshot().code);
        expect(new Set(codes).size).toBe(15);
        await remove.execute({ actorId: MEMBER, taskId: created[0]!.id, audit: AUDIT });
        const next = await create.execute({ actorId: MEMBER, projectId, title: 'Tras borrar', type: 'bug' });
        expect(next.snapshot().code).toBe('WEB-16');
      }
    });

    it('borrar y editar a la vez: la edición da 404 o va antes, y nunca resucita la tarea', async () => {
      for (let round = 0; round < ROUNDS * 2; round += 1) {
        const projectId = id();
        const { create, update, remove } = useCases(projectId);
        const task = await create.execute({ actorId: MEMBER, projectId, title: 'Carrera', type: 'bug' });
        const [edit, removal] = await Promise.allSettled([
          update.execute({ actorId: MEMBER, taskId: task.id, change: { title: 'Editada en carrera' } }),
          remove.execute({ actorId: MEMBER, taskId: task.id, audit: AUDIT }),
        ]);
        expect(removal.status).toBe('fulfilled');
        if (edit.status === 'rejected') {
          expect(edit.reason).toBeInstanceOf(TaskNotFoundError);
        }
        const doc = await db.collection<TaskDocument>('tasks').findOne({ _id: new ObjectId(task.id) });
        expect(doc?.deletedAt).toBeInstanceOf(Date);
        expect(await new MongoUnscopedTaskLookup(db).findNotDeletedById(task.id)).toBeNull();
      }
    });
  });

  describe('orden (D-24) y paginación estable', () => {
    const projectId = id();
    let all: Task[];

    beforeAll(async () => {
      const repo = new MongoTaskRepository(db);
      all = Array.from({ length: 30 }, (_, i) =>
        newTask(projectId, {
          // Muchos empates a propósito: el desempate por _id hace el orden total.
          priority: TASK_PRIORITIES[i % 4] as TaskPriority,
          dueDate: i % 3 === 0 ? null : new Date(Date.UTC(2027, 0, 1 + (i % 5))),
          now: new Date(NOW.getTime() + (i % 4) * 1000),
        }),
      );
      for (const [i, task] of all.entries()) {
        task.changeStatus(TASK_STATUSES[i % 5] as TaskStatus, new Date(NOW.getTime() + (i % 6) * 1000));
        await repo.insert(task);
      }
    });

    const ids = (tasks: readonly Task[]) => tasks.map((task) => task.id);
    const list = async (sort: TaskSort, page = 1, pageSize = 100) =>
      (await new MongoTaskRepository(db).list(projectId, query({ sort, page: { page, pageSize } }))).items;

    it('sort=priority ordena low < medium < high < critical; -priority al revés', async () => {
      const asc = (await list({ field: 'priority', direction: 'asc' })).map((task) => task.snapshot().priority);
      expect(asc.map((p) => TASK_PRIORITIES.indexOf(p))).toEqual(
        [...asc.map((p) => TASK_PRIORITIES.indexOf(p))].sort(),
      );
      expect(asc[0]).toBe('low');
      expect(asc.at(-1)).toBe('critical');
      const desc = (await list({ field: 'priority', direction: 'desc' })).map((task) => task.snapshot().priority);
      expect(desc[0]).toBe('critical');
    });

    it('sort=status sigue todo, in_progress, in_review, done, blocked', async () => {
      const statuses = (await list({ field: 'status', direction: 'asc' })).map((task) => task.status);
      const firsts = statuses.filter((status, i) => statuses.indexOf(status) === i);
      expect(firsts).toEqual(['todo', 'in_progress', 'in_review', 'done', 'blocked']);
    });

    it('dueDate: los null van al final en las dos direcciones', async () => {
      for (const direction of ['asc', 'desc'] as const) {
        const dates = (await list({ field: 'dueDate', direction })).map((task) => task.snapshot().dueDate);
        const firstNull = dates.indexOf(null);
        expect(firstNull).toBe(20);
        expect(dates.slice(firstNull).every((date) => date === null)).toBe(true);
        const times = dates.slice(0, firstNull).map((date) => date!.getTime());
        expect(times).toEqual([...times].sort((a, b) => (direction === 'asc' ? a - b : b - a)));
      }
    });

    it('todos los órdenes son totales y estables entre páginas (desempate por _id)', async () => {
      for (const field of TASK_SORT_FIELDS) {
        for (const direction of ['asc', 'desc'] as const) {
          const full = ids(await list({ field, direction }));
          const paged: string[] = [];
          for (let page = 1; page <= 5; page += 1) {
            paged.push(...ids(await list({ field, direction }, page, 7)));
          }
          expect(paged, `${direction} ${field}`).toEqual(full);
          expect(ids(await list({ field, direction })), `${direction} ${field} repetido`).toEqual(full);
        }
      }
    });

    it('por defecto -createdAt con -_id de desempate', async () => {
      const result = await list(DEFAULT_TASK_SORT);
      const expected = [...all].sort(
        (a, b) =>
          b.snapshot().createdAt.getTime() - a.snapshot().createdAt.getTime() ||
          (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
      );
      expect(ids(result)).toEqual(ids(expected));
    });
  });

  describe('búsqueda q con $text (D-26)', () => {
    const projectId = id();
    const otherProject = id();
    const tasks: Record<string, Task> = {};

    beforeAll(async () => {
      const repo = new MongoTaskRepository(db);
      tasks['title'] = newTask(projectId, { title: 'Preparar el despliegue' });
      tasks['description'] = newTask(projectId, { title: 'Sin palabra', description: 'Revisar los informes de enero' });
      tasks['unrelated'] = newTask(projectId, { title: 'Otra cosa distinta' });
      tasks['deleted'] = newTask(projectId, { title: 'Despliegue eliminado' });
      tasks['other'] = newTask(otherProject, { title: 'Despliegue de otro proyecto' });
      for (const task of Object.values(tasks)) {
        await repo.insert(task);
      }
      await repo.markDeleted(tasks['deleted'], id(), NOW);
    });

    const search = async (q: string) =>
      (await new MongoTaskRepository(db).list(projectId, query({ filters: { q } }))).items.map((task) => task.id);

    it('encuentra por title y description con stemming en español', async () => {
      expect(await search('despliegues')).toEqual([tasks['title']!.id]);
      expect(await search('informe')).toEqual([tasks['description']!.id]);
    });

    it('no devuelve eliminadas ni tareas de otros proyectos', async () => {
      const found = await search('despliegue');
      expect(found).not.toContain(tasks['deleted']!.id);
      expect(found).not.toContain(tasks['other']!.id);
    });

    it('q es texto literal: ni negación con - ni frases con comillas', async () => {
      expect(literalTextSearch('-informe "despliegue  rápido" a-b')).toBe('informe despliegue rápido a-b');
      expect(await search('-informe')).toEqual([tasks['description']!.id]);
      expect((await search('"despliegue informe"')).sort()).toEqual(
        [tasks['title']!.id, tasks['description']!.id].sort(),
      );
      expect(await search('"-"')).toEqual([]);
    });
  });
});
