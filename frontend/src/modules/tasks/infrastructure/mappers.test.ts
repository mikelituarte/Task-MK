import { describe, expect, it } from 'vitest';

import { taskDto } from './dto';
import { toTask } from './mappers';
import { makeTask } from './__mocks__/tasksServer';

describe('toTask', () => {
  it('normaliza los vacíos a undefined (D-08), también ausentes', () => {
    const dto = taskDto.parse({ ...makeTask(), description: '', assigneeId: null, dueDate: null, estimate: null });
    expect(toTask(dto)).toEqual({
      id: dto.id,
      projectId: dto.projectId,
      code: dto.code,
      title: dto.title,
      status: dto.status,
      priority: dto.priority,
      type: dto.type,
      reporterId: dto.reporterId,
      createdAt: dto.createdAt,
      updatedAt: dto.updatedAt,
    });
    const absent: Record<string, unknown> = { ...makeTask() };
    for (const key of ['description', 'assigneeId', 'dueDate', 'estimate']) {
      delete absent[key];
    }
    expect(toTask(taskDto.parse(absent))).toEqual(toTask(dto));
  });

  it('conserva estimate 0', () => {
    expect(toTask(taskDto.parse({ ...makeTask(), estimate: 0 })).estimate).toBe(0);
  });
});
