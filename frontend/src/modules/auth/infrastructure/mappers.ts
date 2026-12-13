import type { User } from '../domain';

import type { UserDto } from './dto';

export function toUser(dto: UserDto): User {
  return { id: dto.id, email: dto.email, name: dto.name };
}
