import { z } from 'zod';

import { nameField, newPasswordField } from './fields';

// El email sale del token: no se envía (openapi.yaml, `RegisterRequest`).
export const registerSchema = z.object({
  name: nameField,
  password: newPasswordField,
});

export type RegisterValues = z.infer<typeof registerSchema>;
