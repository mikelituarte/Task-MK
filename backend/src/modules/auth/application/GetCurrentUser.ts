import type { Id } from '#src/shared/domain/types.js';

import { UnauthenticatedError } from '#src/modules/auth/domain/errors.js';
import type { UserRepository } from '#src/modules/auth/domain/ports.js';
import { isActive, toUserView, type UserView } from '#src/modules/auth/domain/User.js';

/** `GET /auth/me` (plan-backend F3, tarea 13): una cuenta bloqueada o anonimizada da 401 (D-40). */
export class GetCurrentUser {
  constructor(private readonly users: UserRepository) {}

  async execute(input: { userId: Id }): Promise<UserView> {
    const user = await this.users.findById(input.userId);
    if (user === null || !isActive(user)) {
      throw new UnauthenticatedError();
    }
    return toUserView(user);
  }
}
