import type { UserRepository } from '#src/modules/auth/domain/ports.js';
import { EmailAlreadyRegisteredError } from '#src/modules/auth/domain/errors.js';
import type { NewUser, User } from '#src/modules/auth/domain/User.js';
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

  findManyByIds(ids: readonly Id[]): Promise<User[]> {
    return Promise.resolve(
      ids.flatMap((id) => {
        const user = this.users.get(id);
        return user === undefined ? [] : [{ ...user }];
      }),
    );
  }

  updatePasswordHash(id: Id, passwordHash: string, now: Date): Promise<void> {
    const user = this.users.get(id);
    if (user !== undefined) {
      this.users.set(id, { ...user, passwordHash, updatedAt: now });
    }
    return Promise.resolve();
  }

  create(user: NewUser): Promise<User> {
    if ([...this.users.values()].some((candidate) => candidate.email === user.email)) {
      return Promise.reject(new EmailAlreadyRegisteredError());
    }
    const created: User = {
      id: (this.users.size + 1).toString(16).padStart(24, 'b'),
      email: user.email,
      name: user.name,
      passwordHash: user.passwordHash,
      disabledAt: null,
      anonymizedAt: null,
      createdAt: user.now,
      updatedAt: user.now,
    };
    this.users.set(created.id, created);
    return Promise.resolve({ ...created });
  }

  setDisabledAt(id: Id, disabledAt: Date | null, now: Date): Promise<void> {
    const user = this.users.get(id);
    if (user !== undefined) {
      this.users.set(id, { ...user, disabledAt, updatedAt: now });
    }
    return Promise.resolve();
  }
}
