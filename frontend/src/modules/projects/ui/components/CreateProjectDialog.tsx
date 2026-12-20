// Alta de proyecto en un diálogo sobre el listado (no hay ruta propia en la tabla de F3). Tras crear,
// se navega al resumen del proyecto nuevo.
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/shared/ui/dialog';

import { CreateProjectForm } from '../forms/CreateProjectForm';
import { projectsTexts } from '../texts';

const texts = projectsTexts.create;

export function CreateProjectDialog() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <PlusIcon aria-hidden="true" />
          {projectsTexts.list.create}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{texts.title}</DialogTitle>
          <DialogDescription>{texts.description}</DialogDescription>
        </DialogHeader>
        <CreateProjectForm
          onCancel={() => setOpen(false)}
          onCreated={(project) => {
            setOpen(false);
            void navigate(`/projects/${project.id}`);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
