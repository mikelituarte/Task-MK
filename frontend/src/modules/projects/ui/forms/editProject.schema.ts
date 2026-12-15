// Edición de un proyecto (plan-frontend F5, tarea 4): solo `name` y `description` (REQ-Z03).
import { z } from 'zod';

import type { Project, ProjectChanges } from '../../domain';

import { descriptionField, nameField } from './fields';

export const editProjectSchema = z.object({
  name: nameField,
  description: descriptionField,
});

export type EditProjectFormInput = z.input<typeof editProjectSchema>;
export type EditProjectValues = z.output<typeof editProjectSchema>;

export function editDefaults(project: Project): EditProjectFormInput {
  return { name: project.name, description: project.description ?? '' };
}

// Solo los campos que cambian, comparados ya recortados como hace el backend. `null` si no cambia
// nada: no se envía la petición (`{}` da 400).
export function projectChanges(values: EditProjectValues, project: Project): ProjectChanges | null {
  const nameChanged = values.name !== project.name;
  const descriptionChanged = values.description !== (project.description ?? '');
  if (nameChanged && descriptionChanged) {
    return { name: values.name, description: values.description };
  }
  if (nameChanged) {
    return { name: values.name };
  }
  if (descriptionChanged) {
    return { description: values.description };
  }
  return null;
}
