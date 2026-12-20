import type { Id } from '#src/shared/domain/types.js';

import type { UnscopedTaskLookup } from '#src/modules/tasks/application/access/UnscopedTaskLookup.js';
import type { TaskCodeSequence, TaskListQuery, TaskRepository, TaskSort } from '#src/modules/tasks/domain/ports.js';
import {
  Task,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskEditableField,
  type TaskSnapshot,
} from '#src/modules/tasks/domain/Task.js';

interface StoredTask {
  task: TaskSnapshot;
  deletedAt: Date | null;
  deletedBy: Id | null;
}

const compareIds = (a: Id, b: Id): number => (a < b ? -1 : a > b ? 1 : 0);

const rankOf = (snapshot: TaskSnapshot, sort: TaskSort): number => {
  switch (sort.field) {
    case 'priority':
      return TASK_PRIORITIES.indexOf(snapshot.priority);
    case 'status':
      return TASK_STATUSES.indexOf(snapshot.status);
    case 'createdAt':
    case 'updatedAt':
      return snapshot[sort.field].getTime();
    case 'dueDate':
      return snapshot.dueDate?.getTime() ?? 0;
  }
};

/** Mismo orden que el adaptador Mongo: `null` de `dueDate` al final y desempate por `id`. */
const comparator =
  (sort: TaskSort) =>
  (a: TaskSnapshot, b: TaskSnapshot): number => {
    const dir = sort.direction === 'asc' ? 1 : -1;
    if (sort.field === 'dueDate' && (a.dueDate === null) !== (b.dueDate === null)) {
      return a.dueDate === null ? 1 : -1;
    }
    return dir * (rankOf(a, sort) - rankOf(b, sort)) || dir * compareIds(a.id, b.id);
  };

/** Aproximación de `$text` para tests unitarios: algún término en `title` o `description`. */
const matchesText = (snapshot: TaskSnapshot, q: string): boolean => {
  const text = `${snapshot.title} ${snapshot.description}`.toLowerCase();
  return q
    .replace(/"/g, ' ')
    .split(/\s+/)
    .map((term) => term.replace(/^-+/, '').toLowerCase())
    .some((term) => term !== '' && text.includes(term));
};

/**
 * Fake de `TaskRepository` y del puerto interno del guard (plan-backend §7). Respeta el mismo
 * contrato que Mongo: ningún método devuelve ni modifica una tarea eliminada (REQ-Z07).
 */
export class InMemoryTaskRepository implements TaskRepository, UnscopedTaskLookup {
  readonly stored = new Map<Id, StoredTask>();

  /** Tareas no eliminadas: el único acceso de lectura y escritura (filtro único). */
  private notDeleted(id: Id): StoredTask | undefined {
    const stored = this.stored.get(id);
    return stored === undefined || stored.deletedAt !== null ? undefined : stored;
  }

  add(task: Task, deleted: { at: Date; by: Id } | null = null): Task {
    this.stored.set(task.id, { task: task.snapshot(), deletedAt: deleted?.at ?? null, deletedBy: deleted?.by ?? null });
    return task;
  }

  findNotDeletedById(taskId: Id): Promise<Task | null> {
    const stored = this.notDeleted(taskId);
    return Promise.resolve(stored === undefined ? null : Task.restore(stored.task));
  }

  insert(task: Task): Promise<void> {
    if (
      [...this.stored.values()].some((s) => s.task.projectId === task.projectId && s.task.code === task.snapshot().code)
    ) {
      return Promise.reject(new Error('InMemoryTaskRepository: code duplicado'));
    }
    this.add(task);
    return Promise.resolve();
  }

  list(projectId: Id, query: TaskListQuery): Promise<{ items: Task[]; total: number }> {
    const { filters } = query;
    const all = [...this.stored.keys()]
      .map((id) => this.notDeleted(id)?.task)
      .filter((task): task is TaskSnapshot => task !== undefined && task.projectId === projectId)
      .filter((task) => filters.status === undefined || task.status === filters.status)
      .filter((task) => filters.priority === undefined || task.priority === filters.priority)
      .filter((task) => filters.type === undefined || task.type === filters.type)
      .filter((task) => filters.assigneeId === undefined || task.assigneeId === filters.assigneeId)
      .filter((task) => filters.q === undefined || matchesText(task, filters.q))
      .sort(comparator(query.sort));
    const start = (query.page.page - 1) * query.page.pageSize;
    return Promise.resolve({
      items: all.slice(start, start + query.page.pageSize).map((task) => Task.restore(task)),
      total: all.length,
    });
  }

  saveChanges(task: Task, fields: readonly TaskEditableField[]): Promise<Task | null> {
    const next = task.snapshot();
    return this.conditionalSet(next, (current) => {
      const updated: TaskSnapshot = { ...current, updatedAt: next.updatedAt };
      for (const field of fields) {
        Object.assign(updated, { [field]: next[field] });
      }
      return updated;
    });
  }

  saveStatus(task: Task): Promise<Task | null> {
    const next = task.snapshot();
    return this.conditionalSet(next, (current) => ({ ...current, status: next.status, updatedAt: next.updatedAt }));
  }

  markDeleted(task: Task, deletedBy: Id, now: Date): Promise<boolean> {
    const stored = this.notDeleted(task.id);
    if (stored === undefined || stored.task.projectId !== task.projectId) {
      return Promise.resolve(false);
    }
    stored.deletedAt = now;
    stored.deletedBy = deletedBy;
    return Promise.resolve(true);
  }

  /** Excepción documentada (D-25): incluye las eliminadas. */
  countForQuota(projectId: Id): Promise<number> {
    return Promise.resolve([...this.stored.values()].filter((s) => s.task.projectId === projectId).length);
  }

  private conditionalSet(next: TaskSnapshot, apply: (current: TaskSnapshot) => TaskSnapshot): Promise<Task | null> {
    const stored = this.notDeleted(next.id);
    if (stored === undefined || stored.task.projectId !== next.projectId) {
      return Promise.resolve(null);
    }
    stored.task = apply(stored.task);
    return Promise.resolve(Task.restore(stored.task));
  }
}

/** Fake de la secuencia de `code`: un contador por proyecto que nunca retrocede. */
export class InMemoryTaskCodeSequence implements TaskCodeSequence {
  readonly counters = new Map<Id, number>();

  next(projectId: Id): Promise<number> {
    const value = (this.counters.get(projectId) ?? 0) + 1;
    this.counters.set(projectId, value);
    return Promise.resolve(value);
  }
}
