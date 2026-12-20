import { describe, expect, it } from 'vitest';

import { TaskAccessGuard } from '#src/modules/tasks/application/TaskAccessGuard.js';
import { TaskNotFoundError } from '#src/modules/tasks/domain/errors.js';
import { Task } from '#src/modules/tasks/domain/Task.js';
import { InMemoryProjectMembershipChecker } from '#src/modules/tasks/infrastructure/persistence/InMemoryProjectMembershipChecker.js';
import { InMemoryTaskRepository } from '#src/modules/tasks/infrastructure/persistence/InMemoryTaskRepository.js';
import { RecordingSecurityEvents } from '../../../../test/support/app.js';

const PROJECT = 'a'.repeat(24);
const OTHER_PROJECT = 'b'.repeat(24);
const MEMBER = 'c'.repeat(24);
const NOW = new Date('2026-12-06T10:00:00.000Z');

const task = (id: string, projectId: string) =>
  Task.create({
    id,
    projectId,
    code: `WEB-${id.slice(-1)}`,
    title: 'Tarea',
    type: 'chore',
    reporterId: MEMBER,
    now: NOW,
  });

describe('TaskAccessGuard (§3.6)', () => {
  const setup = () => {
    const tasks = new InMemoryTaskRepository();
    const memberships = new InMemoryProjectMembershipChecker();
    memberships.addProject(PROJECT, 'WEB', { [MEMBER]: 'member' });
    memberships.addProject(OTHER_PROJECT, 'API', {});
    tasks.add(task('1'.repeat(24), PROJECT));
    tasks.add(task('2'.repeat(24), OTHER_PROJECT));
    tasks.add(task('3'.repeat(24), PROJECT), { at: NOW, by: MEMBER });
    return new TaskAccessGuard(tasks, memberships, new RecordingSecurityEvents());
  };

  it('carga la tarea con la pertenencia del actor', async () => {
    const access = await setup().loadForMember('1'.repeat(24), MEMBER);
    expect(access.task.id).toBe('1'.repeat(24));
    expect(access.membership).toEqual({ projectId: PROJECT, role: 'member', archived: false, key: 'WEB' });
  });

  it.each([
    ['inexistente', 'f'.repeat(24)],
    ['de un proyecto del que no es miembro', '2'.repeat(24)],
    ['eliminada', '3'.repeat(24)],
  ])('tarea %s: el mismo TaskNotFoundError', async (_label, taskId) => {
    await expect(setup().loadForMember(taskId, MEMBER)).rejects.toBeInstanceOf(TaskNotFoundError);
  });
});
