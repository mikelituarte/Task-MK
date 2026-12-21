// Cambio de estado de una tarea con un `DropdownMenu` (plan-frontend F7, tarea 5). Lo usan la tabla,
// el Kanban y el panel, y es el **único** sitio de la UI que llama a `useChangeTaskStatus`: añadir
// drag & drop solo tendría que llamar al mismo hook.
//
// Con teclado: Tab hasta el botón, Intro o flecha abajo abre el menú, las flechas recorren los
// estados e Intro elige. El estado actual aparece marcado y desactivado: no hay petición sin cambio.
// En un proyecto archivado (o sin permiso de escritura) solo se muestra el estado.
import { CheckIcon, ChevronDownIcon } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

import { useChangeTaskStatus } from '../../application';
import { TASK_STATUSES, type Task } from '../../domain';
import { taskErrorMessage } from '../taskErrors';
import { tasksTexts } from '../texts';

import { StatusBadge } from './TaskBadges';

interface StatusMenuProps {
  readonly task: Task;
  readonly projectId: string;
  readonly canWrite: boolean;
}

const texts = tasksTexts.statusMenu;

export function StatusMenu({ task, projectId, canWrite }: StatusMenuProps) {
  // El aviso va en el hook y no en `mutate`: en el Kanban la tarjeta cambia de columna y este
  // componente se desmonta antes de que llegue la respuesta.
  const change = useChangeTaskStatus(projectId, { onError: (error) => void toast.error(taskErrorMessage(error)) });

  if (!canWrite) {
    return <StatusBadge status={task.status} />;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={texts.trigger(task.code, tasksTexts.status[task.status])}
          className="gap-1"
        >
          {tasksTexts.status[task.status]}
          <ChevronDownIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>{texts.label}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {TASK_STATUSES.map((status) => {
          const current = status === task.status;
          return (
            <DropdownMenuItem key={status} disabled={current} onSelect={() => change.mutate({ task, status })}>
              {current ? <CheckIcon aria-hidden="true" /> : <span aria-hidden="true" className="size-4" />}
              {tasksTexts.status[status]}
              {current ? <span className="sr-only">{texts.current}</span> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
