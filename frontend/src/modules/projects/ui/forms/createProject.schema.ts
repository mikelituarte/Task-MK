import { z } from 'zod';

import { descriptionField, keyField, nameField } from './fields';

export const createProjectSchema = z.object({
  key: keyField,
  name: nameField,
  description: descriptionField,
});

export type CreateProjectFormInput = z.input<typeof createProjectSchema>;
export type CreateProjectValues = z.output<typeof createProjectSchema>;
