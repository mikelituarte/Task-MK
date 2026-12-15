import type { Id } from '#src/shared/domain/types.js';

import type { DirectoryUser, UserDirectory } from '#src/modules/projects/domain/ports.js';

/** Fake de `UserDirectory` que cuenta las consultas (resolución por lote, F5 tarea 6). */
export class InMemoryUserDirectory implements UserDirectory {
  readonly users = new Map<Id, DirectoryUser>();
  calls = 0;

  add(user: DirectoryUser): DirectoryUser {
    this.users.set(user.id, { ...user });
    return user;
  }

  findByIds(ids: readonly Id[]): Promise<readonly DirectoryUser[]> {
    this.calls += 1;
    return Promise.resolve(ids.flatMap((id) => (this.users.has(id) ? [{ ...this.users.get(id)! }] : [])));
  }

  findIdByEmail(email: string): Promise<Id | null> {
    this.calls += 1;
    return Promise.resolve([...this.users.values()].find((user) => user.email === email)?.id ?? null);
  }
}
