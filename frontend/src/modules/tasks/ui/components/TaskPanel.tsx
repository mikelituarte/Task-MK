// Contenido del panel lateral de una tarea (plan-frontend F7, tarea 5): detalle, edición y
// eliminación.
//
// - «No encontrado» sin indicar el motivo con un 404 y si `task.projectId` no es el de la ruta
//   (SEC-015).
// - El título y la descripción son texto plano: la descripción conserva los saltos de línea, sin
//   enlaces automáticos ni markdown (REQ-C07).
// - Editar y cambiar de estado, solo si el proyecto no está archivado; eliminar, además, solo para el
//   `owner` y el autor, con confirmación.
import { useState } from 'react';
import { toast } from 'sonner';

import { useSession } from '@/modules/auth';
import { useProjectPermissions, type Project } from '@/modules/projects';
import { formatDate } from '@/shared/lib';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { ErrorState } from '@/shared/ui/ErrorState';
import { LoadingState } from '@/shared/ui/LoadingState';
import { SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';

import { useDeleteTask, useTask, useUpdateTask } from '../../application';
import { canDeleteTask, taskChanges, type Task } from '../../domain';
import { formatDueDate } from '../dueDateFormat';
import { TaskForm } from '../forms/TaskForm';
import { toTaskValues } from '../forms/taskForm.schema';
import { assigneeName, personName } from '../people';
import { isNotFound, taskErrorMessage } from '../taskErrors';
import { tasksTexts } from '../texts';

import { ArchivedProjectNotice } from './ArchivedProjectNotice';
import { StatusMenu } from './StatusMenu';
import { PriorityBadge, TypeBadge } from './TaskBadges';

const texts = tasksTexts.detail;
const f = tasksTexts.fields;

interface TaskPanelProps {
  readonly project: Project;
  readonly taskId: string;
  readonly onClose: () => Promise<void> | void;
}

export function TaskPanel({ project, taskId, onClose }: TaskPanelProps) {
  const query = useTask(taskId);

  // Un 404 manda aunque haya datos anteriores en caché (p. ej. tras borrarla otra persona).
  if ((query.isError && isNotFound(query.error)) || (query.data && query.data.projectId !== project.id)) {
    return <TaskNotFound onClose={onClose} />;
  }
  if (query.data) {
    return <TaskDetail project={project} task={query.data} onClose={onClose} />;
  }
  return (
    <>
      <SheetHeader>
        <SheetTitle className={query.isError ? undefined : 'sr-only'}>
          {query.isError ? tasksTexts.notFound.title : texts.loading}
        </SheetTitle>
        <SheetDescription className="sr-only">{texts.loading}</SheetDescription>
      </SheetHeader>
      <div className="px-4">
        {query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingState rows={4} />
        )}
      </div>
    </>
  );
}

function TaskNotFound({ onClose }: { readonly onClose: () => Promise<void> | void }) {
  return (
    <>
      <SheetHeader>
        <SheetTitle>{tasksTexts.notFound.title}</SheetTitle>
        <SheetDescription>{tasksTexts.notFound.description}</SheetDescription>
      </SheetHeader>
      <div className="px-4">
        <Button variant="outline" onClick={() => void onClose()}>
          {tasksTexts.notFound.back}
        </Button>
      </div>
    </>
  );
}

interface TaskDetailProps {
  readonly project: Project;
  readonly task: Task;
  readonly onClose: () => Promise<void> | void;
}

function TaskDetail({ project, task, onClose }: TaskDetailProps) {
  const { user } = useSession();
  const permissions = useProjectPermissions(project);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const update = useUpdateTask(project.id, task.id);
  // Tras eliminar se cierra el panel (conservando los filtros) y se avisa. Va en el hook y no en
  // `mutate`: al cerrar el panel este componente se desmonta.
  const remove = useDeleteTask(project.id, task.id, {
    onDeleted: async () => {
      await onClose();
      toast.success(tasksTexts.deleteConfirm.success);
    },
  });
  const canEdit = permissions.canWrite;
  const canDelete = permissions.canWrite && canDeleteTask(task, user?.id, permissions.isOwner);

  const onDelete = () => {
    remove.mutate(undefined, {
      onError: (error) => void toast.error(taskErrorMessage(error)),
    });
  };

  return (
    <>
      <SheetHeader>
        <SheetDescription className="font-mono">{task.code}</SheetDescription>
        <SheetTitle className="text-lg break-words">{task.title}</SheetTitle>
      </SheetHeader>
      <div className="flex flex-col gap-6 px-4 pb-6">
        {/* Si el proyecto se archiva mientras se edita, el formulario se cierra y esto explica por qué. */}
        {project.archived ? <ArchivedProjectNotice owner={permissions.isOwner} /> : null}
        {editing && canEdit ? (
          <TaskForm
            project={project}
            task={task}
            label={texts.editTitle(task.code)}
            submitLabel={texts.save}
            submittingLabel={texts.saving}
            cancelLabel={texts.cancel}
            onCancel={() => setEditing(false)}
            onSubmit={async (output) => {
              const changes = taskChanges(toTaskValues(output), task);
              if (changes !== null) {
                await update.mutateAsync(changes);
                toast.success(texts.saved);
              }
              setEditing(false);
            }}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <StatusMenu task={task} projectId={project.id} canWrite={canEdit} />
              {canEdit ? (
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  {texts.edit}
                </Button>
              ) : null}
              {canDelete ? (
                <Button variant="destructive" size="sm" onClick={() => setConfirming(true)}>
                  {texts.delete}
                </Button>
              ) : null}
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">{f.priority}</dt>
              <dd>
                <PriorityBadge priority={task.priority} />
              </dd>
              <dt className="text-muted-foreground">{f.type}</dt>
              <dd>
                <TypeBadge type={task.type} />
              </dd>
              <dt className="text-muted-foreground">{f.assignee}</dt>
              <dd>{assigneeName(project, task.assigneeId)}</dd>
              <dt className="text-muted-foreground">{f.reporter}</dt>
              <dd>{personName(project, task.reporterId)}</dd>
              <dt className="text-muted-foreground">{f.dueDate}</dt>
              <dd>{task.dueDate ? formatDueDate(task.dueDate) : tasksTexts.noDueDate}</dd>
              <dt className="text-muted-foreground">{f.estimate}</dt>
              <dd>{task.estimate === undefined ? tasksTexts.noEstimate : task.estimate.toLocaleString('es-ES')}</dd>
              <dt className="text-muted-foreground">{f.createdAt}</dt>
              <dd>{formatDate(task.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</dd>
              <dt className="text-muted-foreground">{f.updatedAt}</dt>
              <dd>{formatDate(task.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}</dd>
            </dl>
            <section aria-label={f.description} className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">{f.description}</h3>
              {task.description ? (
                <p className="text-sm break-words whitespace-pre-wrap">{task.description}</p>
              ) : (
                <p className="text-sm text-muted-foreground">{tasksTexts.noDescription}</p>
              )}
            </section>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={tasksTexts.deleteConfirm.title(task.code)}
        description={tasksTexts.deleteConfirm.description}
        confirmLabel={tasksTexts.deleteConfirm.confirm}
        cancelLabel={tasksTexts.deleteConfirm.cancel}
        onConfirm={onDelete}
      />
    </>
  );
}
