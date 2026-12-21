// DTO → dominio. `description` vacía y `assigneeId`, `dueDate` y `estimate` nulos o ausentes pasan a
// `undefined` (D-08). Los campos se copian uno a uno: lo que el backend añada no llega al dominio.
import type { Paginated } from '@/shared/domain';

import type { Task } from '../domain';

import type { TaskDto, TaskPageDto } from './dto';

export function toTask(dto: TaskDto): Task {
  return {
    id: dto.id,
    projectId: dto.projectId,
    code: dto.code,
    title: dto.title,
    ...(dto.description ? { description: dto.description } : {}),
    status: dto.status,
    priority: dto.priority,
    type: dto.type,
    ...(dto.assigneeId ? { assigneeId: dto.assigneeId } : {}),
    reporterId: dto.reporterId,
    ...(dto.dueDate ? { dueDate: dto.dueDate } : {}),
    ...(dto.estimate !== null && dto.estimate !== undefined ? { estimate: dto.estimate } : {}),
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

export function toTaskPage(dto: TaskPageDto): Paginated<Task> {
  return { data: dto.data.map(toTask), meta: { ...dto.meta } };
}
