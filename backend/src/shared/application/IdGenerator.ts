import type { Id } from '#src/shared/domain/types.js';

export interface IdGenerator {
  generate(): Id;
}
