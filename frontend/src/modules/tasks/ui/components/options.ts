// Opciones de los `Select` de filtros y formulario. Radix no admite el valor vacío: «todos» y «sin
// asignar» usan un centinela que nunca llega al backend.
import type { Project } from '@/modules/projects';
import type { Id } from '@/shared/domain';

import { TASK_PRIORITIES, TASK_SORTS, TASK_STATUSES, TASK_TYPES } from '../../domain';
import { tasksTexts } from '../texts';

import type { SelectOption } from './OptionSelect';

export const ALL = '__all__';
export const UNASSIGNED = '__none__';

export const statusOptions: readonly SelectOption[] = TASK_STATUSES.map((value) => ({
  value,
  label: tasksTexts.status[value],
}));
export const priorityOptions: readonly SelectOption[] = TASK_PRIORITIES.map((value) => ({
  value,
  label: tasksTexts.priority[value],
}));
export const typeOptions: readonly SelectOption[] = TASK_TYPES.map((value) => ({
  value,
  label: tasksTexts.type[value],
}));
export const sortOptions: readonly SelectOption[] = TASK_SORTS.map((value) => ({
  value,
  label: tasksTexts.sort[value],
}));

export const withAll = (options: readonly SelectOption[]): SelectOption[] => [
  { value: ALL, label: tasksTexts.filters.all },
  ...options,
];

// Miembros del proyecto. Si `current` es alguien que ya no es miembro, se añade como «Antiguo miembro»
// para no perder el valor (D-19, D-34).
export function memberOptions(project: Project, current: Id | undefined): SelectOption[] {
  const options = project.members.map((member) => ({ value: member.userId, label: member.name }));
  if (current !== undefined && !project.members.some((member) => member.userId === current)) {
    options.push({ value: current, label: tasksTexts.formerMember });
  }
  return options;
}
