import { ObjectId } from 'mongodb';

import type { IdGenerator } from '#src/shared/application/IdGenerator.js';
import type { Id } from '#src/shared/domain/types.js';

export class ObjectIdGenerator implements IdGenerator {
  generate(): Id {
    return new ObjectId().toHexString();
  }
}
