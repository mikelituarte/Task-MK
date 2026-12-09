import type { UserRepository } from '#src/modules/auth/domain/ports.js';
import type { User } from '#src/modules/auth/domain/User.js';
import type { Id } from '#src/shared/domain/types.js';

/** Fake de `UserRepository` para tests unitarios (plan-backend §7). */
export class InMemoryUserRepository implements UserRepository {
  readonly users = new Map<Id, User>();

  add(user: User): User {
    this.users.set(user.id, { ...user });
    return user;
  }

  findByEmail(email: string): Promise<User | null> {
    const user = [...this.users.values()].find((candidate) => candidate.email === email);
    return Promise.resolve(user === undefined ? null : { ...user });
  }

  findById(id: Id): Promise<User | null> {
    const user = this.users.get(id);
    return Promise.resolve(user === undefined ? null : { ...user });
  }

  updatePasswordHash(id: Id, passwordHash: string, now: Date): Promise<void> {
    const user = this.users.get(id);
    if (user !== undefined) {
      this.users.set(id, { ...user, passwordHash, updatedAt: now });
    }
    return Promise.resolve();
  }
}
