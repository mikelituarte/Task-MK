import { ObjectId, type Db } from 'mongodb';

import type { TaskPriority, TaskStatus, TaskType } from '#src/modules/tasks/domain/Task.js';

/** Ayudantes de `tasks` para tests: rutas y alta directa en `mongod` (sin pasar por la API). */

export const TASKS = {
  collection: (projectId: string) => `/api/v1/projects/${projectId}/tasks`,
  task: (taskId: string) => `/api/v1/tasks/${taskId}`,
  status: (taskId: string) => `/api/v1/tasks/${taskId}/status`,
} as const;

export interface InsertTaskOptions {
  projectId: string;
  reporterId: string;
  code?: string;
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  type?: TaskType;
  assigneeId?: string | null;
  deletedAt?: Date | null;
  createdAt?: Date;
}

let taskSequence = 0;

/** Inserta una tarea con todos los campos de §4.2 (vacíos a `null`, D-17). Devuelve su ID. */
export const insertTask = async (db: Db, options: InsertTaskOptions): Promise<string> => {
  const now = options.createdAt ?? new Date('2026-12-01T00:00:00.000Z');
  const result = await db.collection('tasks').insertOne({
    projectId: new ObjectId(options.projectId),
    code: options.code ?? `TEST-${(taskSequence += 1)}`,
    title: options.title ?? 'Tarea de prueba',
    description: options.description ?? '',
    status: options.status ?? 'todo',
    priority: options.priority ?? 'medium',
    type: options.type ?? 'chore',
    assigneeId:
      options.assigneeId === undefined || options.assigneeId === null ? null : new ObjectId(options.assigneeId),
    reporterId: new ObjectId(options.reporterId),
    dueDate: null,
    estimate: null,
    deletedAt: options.deletedAt ?? null,
    deletedBy: options.deletedAt === undefined || options.deletedAt === null ? null : new ObjectId(options.reporterId),
    createdAt: now,
    updatedAt: now,
  });
  return result.insertedId.toHexString();
};
