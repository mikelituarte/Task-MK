// Validación de respuestas con Zod (plan-frontend §3.1): todo adaptador valida lo que recibe.
// Una respuesta que no cumple el esquema es un AppError `contract`, nunca una excepción sin tratar.
import type { z } from 'zod';

import { contractError } from './errorMapper';

export function parseContract<Schema extends z.ZodType>(schema: Schema, data: unknown): z.output<Schema> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw contractError();
  }
  return parsed.data;
}
