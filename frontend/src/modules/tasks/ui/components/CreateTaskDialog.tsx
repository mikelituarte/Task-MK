// Alta de tarea en un diálogo sobre el listado (plan-frontend F7, tarea 5). La tarea nace en `todo`.
// Tras crear se cierra el diálogo y un aviso muestra su código.
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import type { Project } from '@/modules/projects';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/shared/ui/dialog';

import { useCreateTask } from '../../application';
import { TaskForm } from '../forms/TaskForm';
import { toCreateInput, toTaskValues } from '../forms/taskForm.schema';
import { tasksTexts } from '../texts';

const texts = tasksTexts.create;

export function CreateTaskDialog({ project }: { readonly project: Project }) {
  const [open, setOpen] = useState(false);
  const create = useCreateTask(project.id);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <PlusIcon aria-hidden="true" />
          {tasksTexts.list.create}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{texts.title}</DialogTitle>
          <DialogDescription>{texts.description}</DialogDescription>
        </DialogHeader>
        <TaskForm
          project={project}
          label={texts.title}
          submitLabel={texts.submit}
          submittingLabel={texts.submitting}
          cancelLabel={texts.cancel}
          onCancel={() => setOpen(false)}
          onSubmit={async (output) => {
            const task = await create.mutateAsync(toCreateInput(toTaskValues(output)));
            toast.success(texts.success(task.code));
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
