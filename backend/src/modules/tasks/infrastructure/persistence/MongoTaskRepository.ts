import { ObjectId, type Collection, type Db, type Document, type Filter } from 'mongodb';

import type { Id } from '#src/shared/domain/types.js';
import { toObjectId } from '#src/shared/infrastructure/database/objectId.js';

import type { UnscopedTaskLookup } from '#src/modules/tasks/application/access/UnscopedTaskLookup.js';
import type { TaskListQuery, TaskRepository, TaskSort } from '#src/modules/tasks/domain/ports.js';
import {
  Task,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskEditableField,
  type TaskPriority,
  type TaskSnapshot,
  type TaskStatus,
  type TaskType,
} from '#src/modules/tasks/domain/Task.js';

/** Documento de `tasks` (plan-backend §4.2). Los vacíos se guardan como `null` (D-17, §4.1). */
export interface TaskDocument {
  _id: ObjectId;
  projectId: ObjectId;
  code: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  type: TaskType;
  assigneeId: ObjectId | null;
  reporterId: ObjectId;
  dueDate: Date | null;
  estimate: number | null;
  deletedAt: Date | null;
  deletedBy: ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * **Filtro único de no eliminadas** (plan-backend F7, tarea 3; REQ-Z07): toda consulta y toda
 * escritura de este fichero pasa por aquí, salvo `countForQuota` (D-25, documentada). Además,
 * `deletedAt: null` es la expresión de los índices parciales de M1: sin él no se usan.
 */
export const notDeleted = (filter: Filter<TaskDocument>): Filter<TaskDocument> => ({ ...filter, deletedAt: null });

/** Campo a campo: ignora los campos desconocidos (expand/contract, §4.1). */
export const toTask = (doc: TaskDocument): Task =>
  Task.restore({
    id: doc._id.toHexString(),
    projectId: doc.projectId.toHexString(),
    code: doc.code,
    title: doc.title,
    description: doc.description ?? '',
    status: doc.status,
    priority: doc.priority,
    type: doc.type,
    assigneeId: doc.assigneeId?.toHexString() ?? null,
    reporterId: doc.reporterId.toHexString(),
    dueDate: doc.dueDate ?? null,
    estimate: doc.estimate ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  });

const objectIdOf = (id: Id): ObjectId => {
  const objectId = toObjectId(id);
  if (objectId === null) {
    throw new Error('MongoTaskRepository: ID con formato no válido');
  }
  return objectId;
};

/** Valor persistido de un campo editable, leído de la entidad (nunca del body, §4.1). */
const persisted = (snapshot: TaskSnapshot, field: TaskEditableField): unknown => {
  if (field === 'assigneeId') {
    return snapshot.assigneeId === null ? null : objectIdOf(snapshot.assigneeId);
  }
  return snapshot[field];
};

/**
 * `q` como texto literal (decisión de BE-F7): sin comillas (frase) ni `-` al inicio de un
 * término (negación). El `-` interior ya separa términos en `$text`. Los términos se combinan
 * con O, como hace `$text`.
 */
export const literalTextSearch = (q: string): string =>
  q
    .replace(/"/g, ' ')
    .split(/\s+/)
    .map((term) => term.replace(/^-+/, ''))
    .filter((term) => term !== '')
    .join(' ');

const RANK = '_sortRank';
const NO_DUE_DATE = '_sortNoDueDate';

/**
 * Etapas de orden (D-24, decisión de BE-F7). Siempre total: desempate por `_id` en la misma
 * dirección. `priority` y `status` se ordenan por su posición en la lista semántica; los
 * `dueDate` a `null` van siempre al final, en las dos direcciones.
 */
export const sortStages = (sort: TaskSort): Document[] => {
  const dir = sort.direction === 'asc' ? 1 : -1;
  switch (sort.field) {
    case 'createdAt':
    case 'updatedAt':
      return [{ $sort: { [sort.field]: dir, _id: dir } }];
    case 'priority':
    case 'status': {
      const order: readonly string[] = sort.field === 'priority' ? TASK_PRIORITIES : TASK_STATUSES;
      return [
        { $addFields: { [RANK]: { $indexOfArray: [order, `$${sort.field}`] } } },
        { $sort: { [RANK]: dir, _id: dir } },
      ];
    }
    case 'dueDate':
      return [
        { $addFields: { [NO_DUE_DATE]: { $cond: [{ $eq: ['$dueDate', null] }, 1, 0] } } },
        { $sort: { [NO_DUE_DATE]: 1, dueDate: dir, _id: dir } },
      ];
  }
};

/** Filtro de `ListTasks` desde valores ya validados por Zod; `projectId` siempre presente. */
export const listFilter = (projectId: ObjectId, query: TaskListQuery): Filter<TaskDocument> | null => {
  const { filters } = query;
  const filter: Filter<TaskDocument> = { projectId };
  if (filters.status !== undefined) {
    filter.status = filters.status;
  }
  if (filters.priority !== undefined) {
    filter.priority = filters.priority;
  }
  if (filters.type !== undefined) {
    filter.type = filters.type;
  }
  if (filters.assigneeId !== undefined) {
    const assignee = toObjectId(filters.assigneeId);
    if (assignee === null) {
      return null;
    }
    filter.assigneeId = assignee;
  }
  if (filters.q !== undefined) {
    const search = literalTextSearch(filters.q);
    if (search === '') {
      return null;
    }
    filter.$text = { $search: search };
  }
  return notDeleted(filter);
};

/** Repositorio Mongo de tareas (plan-backend F7). Ver el contrato en `domain/ports.ts`. */
export class MongoTaskRepository implements TaskRepository {
  private readonly tasks: Collection<TaskDocument>;

  constructor(db: Db) {
    this.tasks = db.collection<TaskDocument>('tasks');
  }

  async insert(task: Task): Promise<void> {
    const s = task.snapshot();
    await this.tasks.insertOne({
      _id: objectIdOf(s.id),
      projectId: objectIdOf(s.projectId),
      code: s.code,
      title: s.title,
      description: s.description,
      status: s.status,
      priority: s.priority,
      type: s.type,
      assigneeId: s.assigneeId === null ? null : objectIdOf(s.assigneeId),
      reporterId: objectIdOf(s.reporterId),
      dueDate: s.dueDate,
      estimate: s.estimate,
      deletedAt: null,
      deletedBy: null,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    });
  }

  async list(projectId: Id, query: TaskListQuery): Promise<{ items: Task[]; total: number }> {
    const project = toObjectId(projectId);
    const filter = project === null ? null : listFilter(project, query);
    if (filter === null) {
      return { items: [], total: 0 };
    }
    const { page, pageSize } = query.page;
    // `$match` primero: con `$text`, debe ser la primera etapa; sin él, usa los índices parciales.
    const pipeline: Document[] = [
      { $match: filter },
      ...sortStages(query.sort),
      { $skip: (page - 1) * pageSize },
      { $limit: pageSize },
      { $unset: [RANK, NO_DUE_DATE] },
    ];
    // `total` con un `countDocuments` aparte: recorre el índice sin pasar los documentos por
    // `$facet` (decisión de BE-F7).
    const [docs, total] = await Promise.all([
      this.tasks.aggregate<TaskDocument>(pipeline).toArray(),
      this.tasks.countDocuments(filter),
    ]);
    return { items: docs.map(toTask), total };
  }

  async saveChanges(task: Task, fields: readonly TaskEditableField[]): Promise<Task | null> {
    const s = task.snapshot();
    const set: Record<string, unknown> = { updatedAt: s.updatedAt };
    for (const field of fields) {
      set[field] = persisted(s, field);
    }
    return this.conditionalSet(s, set);
  }

  async saveStatus(task: Task): Promise<Task | null> {
    const s = task.snapshot();
    return this.conditionalSet(s, { status: s.status, updatedAt: s.updatedAt });
  }

  async markDeleted(task: Task, deletedBy: Id, now: Date): Promise<boolean> {
    const s = task.snapshot();
    const result = await this.tasks.updateOne(
      notDeleted({ _id: objectIdOf(s.id), projectId: objectIdOf(s.projectId) }),
      { $set: { deletedAt: now, deletedBy: objectIdOf(deletedBy) } },
    );
    return result.matchedCount === 1;
  }

  async countForQuota(projectId: Id): Promise<number> {
    const project = toObjectId(projectId);
    // Excepción documentada al filtro único (D-25): incluye las eliminadas aún no purgadas.
    return project === null ? 0 : this.tasks.countDocuments({ projectId: project });
  }

  private async conditionalSet(s: TaskSnapshot, set: Record<string, unknown>): Promise<Task | null> {
    const doc = await this.tasks.findOneAndUpdate(
      notDeleted({ _id: objectIdOf(s.id), projectId: objectIdOf(s.projectId) }),
      { $set: set },
      { returnDocument: 'after' },
    );
    return doc === null ? null : toTask(doc);
  }
}

/** Puerto interno del guard (§3.6): la tarea no eliminada con ese `_id`, sin actor. */
export class MongoUnscopedTaskLookup implements UnscopedTaskLookup {
  private readonly tasks: Collection<TaskDocument>;

  constructor(db: Db) {
    this.tasks = db.collection<TaskDocument>('tasks');
  }

  async findNotDeletedById(taskId: Id): Promise<Task | null> {
    const _id = toObjectId(taskId);
    if (_id === null) {
      return null;
    }
    const doc = await this.tasks.findOne(notDeleted({ _id }));
    return doc === null ? null : toTask(doc);
  }
}
