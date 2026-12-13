import { z } from 'zod';

import { existingPasswordField } from './fields';

export const deleteAccountSchema = z.object({
  currentPassword: existingPasswordField,
});

export type DeleteAccountValues = z.infer<typeof deleteAccountSchema>;
