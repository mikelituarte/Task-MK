import { z } from 'zod';

import { authTexts } from '../texts';

import { existingPasswordField } from './fields';

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, authTexts.validation.emailRequired)
    .max(254, authTexts.validation.emailInvalid)
    .pipe(z.email(authTexts.validation.emailInvalid)),
  password: existingPasswordField,
});

export type LoginValues = z.infer<typeof loginSchema>;
