import { describe, expect, it } from 'vitest';

import { ChangeTaskStatus } from '#src/modules/tasks/application/ChangeTaskStatus.js';
import { CreateTask } from '#src/modules/tasks/application/CreateTask.js';
import { DeleteTask } from '#src/modules/tasks/application/DeleteTask.js';
import { GetTask } from '#src/modules/tasks/application/GetTask.js';
import { ListTasks } from '#src/modules/tasks/application/ListTasks.js';
import { TaskAccessGuard } from '#src/modules/tasks/application/TaskAccessGuard.js';
import { UpdateTask } from '#src/modules/tasks/application/UpdateTask.js';
import {
  AssigneeNotMemberError,
  TaskForbiddenError,
  TaskNotFoundError,
  TaskProjectArchivedError,
  TaskProjectNotFoundError,
  TaskQuotaExceededError,
} from '#src/modules/tasks/domain/errors.js';
import { DEFAULT_TASK_SORT } from '#src/modules/tasks/domain/ports.js';
import { InMemoryProjectMembershipChecker } from '#src/modules/tasks/infrastructure/persistence/InMemoryProjectMembershipChecker.js';
import {
  InMemoryTaskCodeSequence,
  InMemoryTaskRepository,
} from '#src/modules/tasks/infrastructure/persistence/InMemoryTaskRepository.js';
import { RecordingSecurityEvents } from '../../../../test/support/app.js';
import { MutableClock } from '../../../../test/support/auth.js';

const AUDIT = { ip: '203.0.113.9', requestId: 'req-7' };
const PROJECT = 'a'.repeat(24);
const OWNER = '1'.repeat(24);
const MEMBER = '2'.repeat(24);
const OTHER_MEMBER = '3'.repeat(24);
const OUTSIDER = '4'.repeat(24);
const MISSING = 'f'.repeat(24);

const setup = (options: { quota?: number; archived?: boolean } = {}) => {
  const clock = new MutableClock();
  const tasks = new InMemoryTaskRepository();
  const sequence = new InMemoryTaskCodeSequence();
  const memberships = new InMemoryProjectMembershipChecker();
  const events = new RecordingSecurityEvents();
  memberships.addProject(
    PROJECT,
    'WEB',
    { [OWNER]: 'owner', [MEMBER]: 'member', [OTHER_MEMBER]: 'member' },
    options.archived ?? false,
  );
  let idSequence = 0;
  const ids = { generate: () => (idSequence += 1).toString(16).padStart(24, '0') };
  const guard = new TaskAccessGuard(tasks, memberships, events);
  return {
    clock,
    tasks,
    sequence,
    memberships,
    events,
    create: new CreateTask({
      guard,
      tasks,
      sequence,
      memberships,
      ids,
      clock,
      ...(options.quota === undefined ? {} : { quota: options.quota }),
    }),
    list: new ListTasks(guard, tasks),
    get: new GetTask(guard),
    update: new UpdateTask({ guard, tasks, memberships, clock }),
    changeStatus: new ChangeTaskStatus({ guard, tasks, clock }),
    remove: new DeleteTask({ guard, tasks, events, clock }),
  };
};

type Context = ReturnType<typeof setup>;

const createTask = (ctx: Context, actorId = MEMBER, extra: Partial<Parameters<CreateTask['execute']>[0]> = {}) =>
  ctx.create.execute({ actorId, projectId: PROJECT, title: 'Revisar informe', type: 'chore', ...extra });

const page = (pageSize = 20, p = 1) => ({ filters: {}, sort: DEFAULT_TASK_SORT, page: { page: p, pageSize } });

describe('CreateTask', () => {
  it('crea en todo con code secuencial, reporterId del actor y vacíos D-17', async () => {
    const ctx = setup();
    const first = await createTask(ctx);
    const second = await createTask(ctx, OWNER, { priority: 'high', assigneeId: OTHER_MEMBER, estimate: 3 });
    expect(first.snapshot()).toMatchObject({
      code: 'WEB-1',
      status: 'todo',
      priority: 'medium',
      reporterId: MEMBER,
      description: '',
      assigneeId: null,
      dueDate: null,
      estimate: null,
    });
    expect(second.snapshot()).toMatchObject({ code: 'WEB-2', priority: 'high', assigneeId: OTHER_MEMBER, estimate: 3 });
  });

  it('orden: pertenencia (404) antes que archivado (422)', async () => {
    const ctx = setup({ archived: true });
    await expect(createTask(ctx, OUTSIDER)).rejects.toBeInstanceOf(TaskProjectNotFoundError);
    await expect(createTask(ctx)).rejects.toBeInstanceOf(TaskProjectArchivedError);
  });

  it('cuota (REQ-Z09): cuenta las eliminadas (D-25) y va antes que assigneeId', async () => {
    const ctx = setup({ quota: 2 });
    const first = await createTask(ctx);
    await createTask(ctx);
    await ctx.remove.execute({ actorId: MEMBER, taskId: first.id, audit: AUDIT });
    await expect(createTask(ctx, MEMBER, { assigneeId: OUTSIDER })).rejects.toBeInstanceOf(TaskQuotaExceededError);
  });

  it('assigneeId no miembro: 422 sin consumir code; null equivale a no indicarlo', async () => {
    const ctx = setup();
    await expect(createTask(ctx, MEMBER, { assigneeId: OUTSIDER })).rejects.toBeInstanceOf(AssigneeNotMemberError);
    expect(ctx.sequence.counters.get(PROJECT)).toBeUndefined();
    const task = await createTask(ctx, MEMBER, { assigneeId: null, dueDate: null, estimate: null });
    expect(task.snapshot()).toMatchObject({ code: 'WEB-1', assigneeId: null });
  });

  it('borrar y volver a crear no reutiliza el code', async () => {
    const ctx = setup();
    const first = await createTask(ctx);
    await ctx.remove.execute({ actorId: MEMBER, taskId: first.id, audit: AUDIT });
    expect((await createTask(ctx)).snapshot().code).toBe('WEB-2');
  });
});

describe('ListTasks y GetTask', () => {
  it('lista solo las no eliminadas del proyecto, también si está archivado', async () => {
    const ctx = setup();
    const first = await createTask(ctx);
    ctx.clock.advance(1);
    const second = await createTask(ctx);
    ctx.clock.advance(1);
    const third = await createTask(ctx);
    await ctx.remove.execute({ actorId: MEMBER, taskId: second.id, audit: AUDIT });
    ctx.memberships.setArchived(PROJECT, true);
    const result = await ctx.list.execute({ actorId: MEMBER, projectId: PROJECT, query: page() });
    expect(result.data.map((task) => task.id)).toEqual([third.id, first.id]);
    expect(result.meta).toEqual({ page: 1, pageSize: 20, total: 2 });
    expect((await ctx.get.execute({ actorId: MEMBER, taskId: first.id })).id).toBe(first.id);
  });

  it('no miembro: 404 de proyecto en el listado y de tarea en el detalle', async () => {
    const ctx = setup();
    const task = await createTask(ctx);
    await expect(ctx.list.execute({ actorId: OUTSIDER, projectId: PROJECT, query: page() })).rejects.toBeInstanceOf(
      TaskProjectNotFoundError,
    );
    await expect(ctx.list.execute({ actorId: MEMBER, projectId: MISSING, query: page() })).rejects.toBeInstanceOf(
      TaskProjectNotFoundError,
    );
    await expect(ctx.get.execute({ actorId: OUTSIDER, taskId: task.id })).rejects.toBeInstanceOf(TaskNotFoundError);
  });
});

describe('UpdateTask', () => {
  it('aplica la lista cerrada; null y "" vacían; repetir valores actualiza updatedAt', async () => {
    const ctx = setup();
    const task = await createTask(ctx, MEMBER, { description: 'Algo', assigneeId: OTHER_MEMBER, estimate: 5 });
    ctx.clock.advance(60);
    const updated = await ctx.update.execute({
      actorId: OTHER_MEMBER,
      taskId: task.id,
      change: { description: '', assigneeId: null, estimate: null, title: 'Revisar informe' },
    });
    expect(updated.snapshot()).toMatchObject({
      title: 'Revisar informe',
      description: '',
      assigneeId: null,
      estimate: null,
      status: 'todo',
      updatedAt: ctx.clock.now(),
    });
  });

  it('assigneeId: 422 si cambia a un no miembro; 200 si se mantiene un exmiembro (D-34)', async () => {
    const ctx = setup();
    const task = await createTask(ctx, MEMBER, { assigneeId: OTHER_MEMBER });
    await expect(
      ctx.update.execute({ actorId: MEMBER, taskId: task.id, change: { assigneeId: OUTSIDER } }),
    ).rejects.toBeInstanceOf(AssigneeNotMemberError);
    ctx.memberships.removeMember(PROJECT, OTHER_MEMBER);
    const same = await ctx.update.execute({
      actorId: MEMBER,
      taskId: task.id,
      change: { assigneeId: OTHER_MEMBER, priority: 'low' },
    });
    expect(same.snapshot()).toMatchObject({ assigneeId: OTHER_MEMBER, priority: 'low' });
    const untouched = await ctx.update.execute({ actorId: MEMBER, taskId: task.id, change: { title: 'Otro título' } });
    expect(untouched.assigneeId).toBe(OTHER_MEMBER);
  });

  it('archivado: 422; eliminada o ajena: 404', async () => {
    const ctx = setup();
    const task = await createTask(ctx);
    await expect(
      ctx.update.execute({ actorId: OUTSIDER, taskId: task.id, change: { title: 'x y z' } }),
    ).rejects.toBeInstanceOf(TaskNotFoundError);
    ctx.memberships.setArchived(PROJECT, true);
    await expect(
      ctx.update.execute({ actorId: MEMBER, taskId: task.id, change: { title: 'x y z' } }),
    ).rejects.toBeInstanceOf(TaskProjectArchivedError);
  });

  it('borrada entre la lectura y la escritura: 404, nunca resucita', async () => {
    const ctx = setup();
    const task = await createTask(ctx);
    const original = ctx.tasks.saveChanges.bind(ctx.tasks);
    ctx.tasks.saveChanges = async (...args) => {
      await ctx.tasks.markDeleted(task, MEMBER, ctx.clock.now());
      return original(...args);
    };
    await expect(
      ctx.update.execute({ actorId: MEMBER, taskId: task.id, change: { title: 'Carrera' } }),
    ).rejects.toBeInstanceOf(TaskNotFoundError);
    expect(await ctx.tasks.findNotDeletedById(task.id)).toBeNull();
  });
});

describe('ChangeTaskStatus', () => {
  it('cambia el estado; el mismo estado responde sin tocar updatedAt', async () => {
    const ctx = setup();
    const task = await createTask(ctx);
    ctx.clock.advance(60);
    const same = await ctx.changeStatus.execute({ actorId: MEMBER, taskId: task.id, status: 'todo' });
    expect(same.snapshot().updatedAt).toEqual(task.snapshot().updatedAt);
    const done = await ctx.changeStatus.execute({ actorId: MEMBER, taskId: task.id, status: 'done' });
    expect(done.snapshot()).toMatchObject({ status: 'done', updatedAt: ctx.clock.now() });
    const back = await ctx.changeStatus.execute({ actorId: OWNER, taskId: task.id, status: 'blocked' });
    expect(back.status).toBe('blocked');
  });

  it('archivado: 422', async () => {
    const ctx = setup();
    const task = await createTask(ctx);
    ctx.memberships.setArchived(PROJECT, true);
    await expect(ctx.changeStatus.execute({ actorId: MEMBER, taskId: task.id, status: 'done' })).rejects.toBeInstanceOf(
      TaskProjectArchivedError,
    );
  });
});

describe('DeleteTask', () => {
  it('autor y owner pueden; un member no autor da 403 con abuse.forbidden', async () => {
    const ctx = setup();
    const byMember = await createTask(ctx);
    const another = await createTask(ctx);
    await expect(
      ctx.remove.execute({ actorId: OTHER_MEMBER, taskId: byMember.id, audit: AUDIT }),
    ).rejects.toBeInstanceOf(TaskForbiddenError);
    expect(ctx.events.events.at(-1)).toMatchObject({
      event: 'abuse.forbidden',
      userId: OTHER_MEMBER,
      result: 'failure',
    });
    await ctx.remove.execute({ actorId: MEMBER, taskId: byMember.id, audit: AUDIT });
    await ctx.remove.execute({ actorId: OWNER, taskId: another.id, audit: AUDIT });
    expect(ctx.events.events.filter((event) => event.event === 'task.deleted')).toEqual([
      {
        event: 'task.deleted',
        userId: MEMBER,
        ...AUDIT,
        result: 'success',
        details: { projectId: PROJECT, taskId: byMember.id },
      },
      {
        event: 'task.deleted',
        userId: OWNER,
        ...AUDIT,
        result: 'success',
        details: { projectId: PROJECT, taskId: another.id },
      },
    ]);
  });

  it('orden: 404 → 403 → 422; una tarea ya eliminada da 404', async () => {
    const ctx = setup();
    const task = await createTask(ctx);
    ctx.memberships.setArchived(PROJECT, true);
    await expect(ctx.remove.execute({ actorId: OUTSIDER, taskId: task.id, audit: AUDIT })).rejects.toBeInstanceOf(
      TaskNotFoundError,
    );
    await expect(ctx.remove.execute({ actorId: OTHER_MEMBER, taskId: task.id, audit: AUDIT })).rejects.toBeInstanceOf(
      TaskForbiddenError,
    );
    await expect(ctx.remove.execute({ actorId: MEMBER, taskId: task.id, audit: AUDIT })).rejects.toBeInstanceOf(
      TaskProjectArchivedError,
    );
    ctx.memberships.setArchived(PROJECT, false);
    await ctx.remove.execute({ actorId: MEMBER, taskId: task.id, audit: AUDIT });
    await expect(ctx.remove.execute({ actorId: MEMBER, taskId: task.id, audit: AUDIT })).rejects.toBeInstanceOf(
      TaskNotFoundError,
    );
  });
});
