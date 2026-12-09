import { ObjectId } from 'mongodb';

import type { Id } from '#src/shared/domain/types.js';

const OBJECT_ID = /^[0-9a-f]{24}$/;

/** `ObjectId` de un `Id`, o `null` si no tiene el formato: nunca lanza con entrada externa. */
export const toObjectId = (id: Id): ObjectId | null => (OBJECT_ID.test(id) ? new ObjectId(id) : null);

export const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
