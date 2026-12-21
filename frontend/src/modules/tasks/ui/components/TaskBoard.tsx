// Kanban (plan-frontend F7, tarea 5; D-17): una columna por estado, sin drag & drop. Cada columna es
// una consulta propia (`status=<x>&pageSize=100`) con «cargar más». Con filtro de estado, solo se
// muestra esa columna. `page` y `pageSize` de la URL no se usan aquí.
import type { Project } from '@/modules/projects';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { ErrorState } from '@/shared/ui/ErrorState';
import { LoadingState } from '@/shared/ui/LoadingState';

import { useBoardColumn } from '../../application';
import { boardFiltersOf, TASK_STATUSES, type Task, type TaskFilters, type TaskStatus } from '../../domain';
import { formatDueDate } from '../dueDateFormat';
import { assigneeName } from '../people';
import { tasksTexts } from '../texts';

import { StatusMenu } from './StatusMenu';
import { PriorityBadge, TypeBadge } from './TaskBadges';
import { TaskLink } from './TaskLink';

const texts = tasksTexts.board;

interface TaskBoardProps {
  readonly project: Project;
  readonly filters: TaskFilters;
  readonly canWrite: boolean;
}

export function TaskBoard({ project, filters, canWrite }: TaskBoardProps) {
  const statuses = filters.status ? [filters.status] : TASK_STATUSES;
  return (
    <div role="region" aria-label={texts.label} className="flex gap-4 overflow-x-auto pb-4">
      {statuses.map((status) => (
        <BoardColumn key={status} project={project} status={status} filters={filters} canWrite={canWrite} />
      ))}
    </div>
  );
}

interface BoardColumnProps extends TaskBoardProps {
  readonly status: TaskStatus;
}

function BoardColumn({ project, status, filters, canWrite }: BoardColumnProps) {
  const query = useBoardColumn(project.id, status, boardFiltersOf(filters));
  const label = tasksTexts.status[status];
  const headingId = `board-column-${status}`;
  const tasks = query.data?.pages.flatMap((page) => page.data) ?? [];
  const total = query.data?.pages[0]?.meta.total;

  return (
    <section aria-labelledby={headingId} className="flex w-72 shrink-0 flex-col gap-3 rounded-lg bg-muted/40 p-3">
      <h2 id={headingId} className="text-sm font-semibold">
        {total === undefined ? label : texts.column(label, total)}
      </h2>
      {query.data === undefined ? (
        query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingState rows={2} />
        )
      ) : tasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">{texts.empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {tasks.map((task) => (
            <li key={task.id}>
              <TaskCard task={task} project={project} canWrite={canWrite} />
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage ? (
        <Button
          variant="outline"
          size="sm"
          disabled={query.isFetchingNextPage}
          aria-label={texts.loadMoreIn(label)}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? texts.loadingMore : texts.loadMore}
        </Button>
      ) : null}
    </section>
  );
}

interface TaskCardProps {
  readonly task: Task;
  readonly project: Project;
  readonly canWrite: boolean;
}

function TaskCard({ task, project, canWrite }: TaskCardProps) {
  return (
    <Card className="gap-2 py-3">
      <CardContent className="flex flex-col gap-2 px-3">
        <span className="font-mono text-xs text-muted-foreground">{task.code}</span>
        <TaskLink task={task} />
        <div className="flex flex-wrap gap-1">
          <PriorityBadge priority={task.priority} />
          <TypeBadge type={task.type} />
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-2 text-xs text-muted-foreground">
          <dt>{tasksTexts.fields.assignee}</dt>
          <dd>{assigneeName(project, task.assigneeId)}</dd>
          {task.dueDate ? (
            <>
              <dt>{tasksTexts.list.columns.dueDate}</dt>
              <dd>{formatDueDate(task.dueDate)}</dd>
            </>
          ) : null}
        </dl>
        <div>
          <StatusMenu task={task} projectId={project.id} canWrite={canWrite} />
        </div>
      </CardContent>
    </Card>
  );
}
