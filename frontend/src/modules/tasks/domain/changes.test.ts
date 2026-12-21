// `PATCH` con solo los campos que cambian (REQ-Z03) y sin `assigneeId` si no cambia (D-34).
import { describe, expect, it } from 'vitest';

import { taskChanges, type TaskFormValues } from './changes';
import type { Task } from './Task';

const FORMER = 'eeeeeeeeeeeeeeeeeeeeeeee';

const task: Task = {
  id: '5555555555555555555555aa',
  projectId: '0123456789abcdef01234567',
  code: 'WEB-1',
  title: 'Título',
  status: 'todo',
  priority: 'medium',
  type: 'feature',
  assigneeId: FORMER,
  reporterId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  dueDate: '2027-03-01T00:00:00.000Z',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const same: TaskFormValues = {
  title: 'Título',
  description: '',
  priority: 'medium',
  type: 'feature',
  assigneeId: FORMER,
  dueDate: '2027-03-01T00:00:00.000Z',
  estimate: null,
};

describe('taskChanges', () => {
  it('sin cambios devuelve null', () => {
    expect(taskChanges(same, task)).toBeNull();
  });

  it('la misma fecha escrita de otra forma no es un cambio', () => {
    expect(taskChanges({ ...same, dueDate: '2027-03-01T00:00:00Z' }, task)).toBeNull();
  });

  it('solo lleva lo que cambia y nunca assigneeId si no cambia (antiguo miembro)', () => {
    expect(taskChanges({ ...same, title: 'Otro título', estimate: 5 }, task)).toEqual({
      title: 'Otro título',
      estimate: 5,
    });
  });

  it('vacía con null y con cadena vacía', () => {
    const withValues: Task = { ...task, description: 'Texto', estimate: 3 };
    expect(
      taskChanges({ ...same, description: '', assigneeId: null, dueDate: null, estimate: null }, withValues),
    ).toEqual({ description: '', assigneeId: null, dueDate: null, estimate: null });
    expect(taskChanges({ ...same, description: '', estimate: null }, withValues)).toEqual({
      description: '',
      estimate: null,
    });
  });
});
