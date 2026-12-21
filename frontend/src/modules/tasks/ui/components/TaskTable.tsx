// Tabla paginada de tareas (plan-frontend F7, tarea 5). Filtros, orden, página y tamaño en la URL.
import type { Project } from '@/modules/projects';
import { EmptyState } from '@/shared/ui/EmptyState';
import { ErrorState } from '@/shared/ui/ErrorState';
import { LoadingState } from '@/shared/ui/LoadingState';
import { Pagination } from '@/shared/ui/Pagination';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';

import { useTasks } from '../../application';
import { hasActiveFilters, PAGE_SIZE_OPTIONS, type TaskFilters } from '../../domain';
import { formatDueDate } from '../dueDateFormat';
import { assigneeName } from '../people';
import { tasksTexts } from '../texts';
import { useClampToLastPage, type useTaskFilters } from '../useTaskFilters';

import { OptionSelect } from './OptionSelect';
import { StatusMenu } from './StatusMenu';
import { PriorityBadge, TypeBadge } from './TaskBadges';
import { TaskLink } from './TaskLink';

const texts = tasksTexts.list;

const pageSizeOptions = PAGE_SIZE_OPTIONS.map((size) => ({ value: String(size), label: String(size) }));

interface TaskTableProps extends Pick<ReturnType<typeof useTaskFilters>, 'change' | 'setPage'> {
  readonly project: Project;
  readonly filters: TaskFilters;
  readonly canWrite: boolean;
}

export function TaskTable({ project, filters, canWrite, change, setPage }: TaskTableProps) {
  const query = useTasks(project.id, filters);
  useClampToLastPage(filters.page, query, setPage);

  if (query.data === undefined) {
    return query.isError ? (
      <ErrorState error={query.error} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingState rows={5} />
    );
  }
  const { data, meta } = query.data;
  if (meta.total === 0) {
    return hasActiveFilters(filters) ? (
      <EmptyState title={texts.noMatchesTitle} description={texts.noMatchesDescription} />
    ) : (
      <EmptyState
        title={texts.emptyTitle}
        description={canWrite ? texts.emptyDescription : texts.emptyArchivedDescription}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {texts.total(meta.total)}
      </p>
      <Table>
        <TableCaption className="sr-only">{texts.caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{texts.columns.code}</TableHead>
            <TableHead>{texts.columns.title}</TableHead>
            <TableHead>{texts.columns.status}</TableHead>
            <TableHead>{texts.columns.priority}</TableHead>
            <TableHead>{texts.columns.type}</TableHead>
            <TableHead>{texts.columns.assignee}</TableHead>
            <TableHead>{texts.columns.dueDate}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((task) => (
            <TableRow key={task.id}>
              <TableCell className="font-mono whitespace-nowrap">{task.code}</TableCell>
              <TableCell className="max-w-md whitespace-normal">
                <TaskLink task={task} />
              </TableCell>
              <TableCell>
                <StatusMenu task={task} projectId={project.id} canWrite={canWrite} />
              </TableCell>
              <TableCell>
                <PriorityBadge priority={task.priority} />
              </TableCell>
              <TableCell>
                <TypeBadge type={task.type} />
              </TableCell>
              <TableCell>{assigneeName(project, task.assigneeId)}</TableCell>
              <TableCell className="whitespace-nowrap">
                {task.dueDate ? formatDueDate(task.dueDate) : tasksTexts.noDueDate}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <OptionSelect
          label={texts.pageSize}
          size="sm"
          className="w-40"
          value={String(filters.pageSize)}
          options={pageSizeOptions}
          onValueChange={(value) => change({ pageSize: Number(value) })}
        />
        <div className="flex-1">
          <Pagination page={filters.page} pageSize={meta.pageSize} total={meta.total} onPageChange={setPage} />
        </div>
      </div>
    </div>
  );
}
