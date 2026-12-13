import { z } from 'zod';

import { existingPasswordField, newPasswordField } from './fields';

export const changePasswordSchema = z.object({
  currentPassword: existingPasswordField,
  newPassword: newPasswordField,
});

export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;
