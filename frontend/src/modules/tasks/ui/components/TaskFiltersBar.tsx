// Filtros, búsqueda y orden del listado (plan-frontend F7, tarea 4). Todo vive en la URL (D-02).
import type { Project } from '@/modules/projects';
import { Button } from '@/shared/ui/button';

import {
  hasActiveFilters,
  isResourceId,
  isTaskPriority,
  isTaskSort,
  isTaskStatus,
  isTaskType,
  type TaskFilters,
} from '../../domain';
import { tasksTexts } from '../texts';
import type { useTaskFilters } from '../useTaskFilters';

import { OptionSelect } from './OptionSelect';
import { ALL, memberOptions, priorityOptions, sortOptions, statusOptions, typeOptions, withAll } from './options';
import { SearchField } from './SearchField';

const texts = tasksTexts.filters;

type Controls = Pick<ReturnType<typeof useTaskFilters>, 'change' | 'setSearch' | 'clear'>;

interface TaskFiltersBarProps extends Controls {
  readonly project: Project;
  readonly filters: TaskFilters;
}

export function TaskFiltersBar({ project, filters, change, setSearch, clear }: TaskFiltersBarProps) {
  const pick = <T,>(value: string, guard: (value: unknown) => value is T): T | undefined =>
    value !== ALL && guard(value) ? value : undefined;
  const isAssignee = (value: unknown): value is string => typeof value === 'string' && isResourceId(value);

  return (
    <div role="search" aria-label={texts.label} className="mb-4 flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="sm:col-span-2 lg:col-span-3 xl:col-span-2">
          <SearchField value={filters.q} onSearch={setSearch} />
        </div>
        <OptionSelect
          label={texts.status}
          value={filters.status ?? ALL}
          options={withAll(statusOptions)}
          onValueChange={(value) => change({ status: pick(value, isTaskStatus) })}
        />
        <OptionSelect
          label={texts.priority}
          value={filters.priority ?? ALL}
          options={withAll(priorityOptions)}
          onValueChange={(value) => change({ priority: pick(value, isTaskPriority) })}
        />
        <OptionSelect
          label={texts.type}
          value={filters.type ?? ALL}
          options={withAll(typeOptions)}
          onValueChange={(value) => change({ type: pick(value, isTaskType) })}
        />
        <OptionSelect
          label={texts.assignee}
          value={filters.assigneeId ?? ALL}
          options={withAll(memberOptions(project, filters.assigneeId))}
          onValueChange={(value) => change({ assigneeId: pick(value, isAssignee) })}
        />
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <OptionSelect
          label={texts.sort}
          className="w-64"
          value={filters.sort}
          options={sortOptions}
          onValueChange={(value) => {
            if (isTaskSort(value)) {
              change({ sort: value });
            }
          }}
        />
        {hasActiveFilters(filters) ? (
          <Button variant="ghost" onClick={clear}>
            {texts.clear}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
