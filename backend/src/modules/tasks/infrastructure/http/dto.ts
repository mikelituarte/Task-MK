import type { Task } from '#src/modules/tasks/domain/Task.js';

import type { TaskDto } from '#src/modules/tasks/infrastructure/http/schemas.js';

/**
 * DTO `Task` campo a campo (plan-backend §8.2, SEC-016): nunca salen `_id`, `deletedAt` ni
 * `deletedBy` (REQ-Z04). Vacíos según D-17: `description` string y el resto `null`.
 */
export const toTaskDto = (task: Task): TaskDto => {
  const s = task.snapshot();
  return {
    id: s.id,
    projectId: s.projectId,
    code: s.code,
    title: s.title,
    description: s.description,
    status: s.status,
    priority: s.priority,
    type: s.type,
    assigneeId: s.assigneeId,
    reporterId: s.reporterId,
    dueDate: s.dueDate?.toISOString() ?? null,
    estimate: s.estimate,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
};
