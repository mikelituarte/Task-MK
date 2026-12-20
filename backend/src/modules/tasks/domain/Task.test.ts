import { describe, expect, it } from 'vitest';

import { Task, taskCode } from '#src/modules/tasks/domain/Task.js';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const LATER = new Date('2026-12-06T11:00:00.000Z');

const newTask = () =>
  Task.create({
    id: '1'.repeat(24),
    projectId: '2'.repeat(24),
    code: taskCode('WEB', 1),
    title: 'Título',
    type: 'bug',
    reporterId: '3'.repeat(24),
    now: NOW,
  });

describe('Task', () => {
  it('se crea en todo, prioridad medium y vacíos según D-17', () => {
    expect(newTask().snapshot()).toEqual({
      id: '1'.repeat(24),
      projectId: '2'.repeat(24),
      code: 'WEB-1',
      title: 'Título',
      description: '',
      status: 'todo',
      priority: 'medium',
      type: 'bug',
      assigneeId: null,
      reporterId: '3'.repeat(24),
      dueDate: null,
      estimate: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it('changeStatus: transiciones libres (D-27); el mismo estado no cambia updatedAt', () => {
    const task = newTask();
    expect(task.changeStatus('done', LATER)).toBe(true);
    expect(task.changeStatus('todo', LATER)).toBe(true);
    expect(task.snapshot().updatedAt).toEqual(LATER);
    const again = newTask();
    expect(again.changeStatus('todo', LATER)).toBe(false);
    expect(again.snapshot().updatedAt).toEqual(NOW);
  });

  it('edit: aplica solo la lista cerrada, devuelve sus campos y no toca status', () => {
    const task = newTask();
    task.changeStatus('in_review', NOW);
    const fields = task.edit({ title: 'Nuevo', assigneeId: null, estimate: 0 }, LATER);
    expect(fields).toEqual(['title', 'assigneeId', 'estimate']);
    expect(task.snapshot()).toMatchObject({ title: 'Nuevo', estimate: 0, status: 'in_review', updatedAt: LATER });
  });

  it('snapshot devuelve una copia', () => {
    const task = newTask();
    const copy = task.snapshot();
    copy.status = 'done';
    expect(task.status).toBe('todo');
  });
});
