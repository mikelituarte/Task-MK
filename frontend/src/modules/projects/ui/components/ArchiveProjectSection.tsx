// Archivar (con confirmación) y desarchivar (sin ella: es reversible y no destruye nada). Solo
// `owner`; la página no lo pinta para un `member`.
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';

import { useArchiveProject, useUnarchiveProject } from '../../application';
import type { Project } from '../../domain';
import { projectErrorMessage } from '../projectErrors';
import { projectsTexts } from '../texts';

const texts = projectsTexts.settings;

function ArchiveButton({ project }: { readonly project: Project }) {
  const archive = useArchiveProject(project.id);
  const confirm = () =>
    archive.mutate(undefined, {
      onSuccess: () => toast.success(texts.archive.success),
      onError: (error) => toast.error(projectErrorMessage(error)),
    });

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" className="self-start" disabled={archive.isPending}>
          {texts.archive.submit}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{texts.archive.confirmTitle}</AlertDialogTitle>
          <AlertDialogDescription>{texts.archive.confirmDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{texts.archive.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={confirm}>{texts.archive.confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function UnarchiveButton({ project }: { readonly project: Project }) {
  const unarchive = useUnarchiveProject(project.id);
  return (
    <Button
      className="self-start"
      disabled={unarchive.isPending}
      onClick={() =>
        unarchive.mutate(undefined, {
          onSuccess: () => toast.success(texts.unarchive.success),
          onError: (error) => toast.error(projectErrorMessage(error)),
        })
      }
    >
      {texts.unarchive.submit}
    </Button>
  );
}

export function ArchiveProjectSection({ project }: { readonly project: Project }) {
  const section = project.archived ? texts.unarchive : texts.archive;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{section.title}</CardTitle>
        <CardDescription>{section.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col">
        {project.archived ? <UnarchiveButton project={project} /> : <ArchiveButton project={project} />}
      </CardContent>
    </Card>
  );
}
