// Abandonar el proyecto desde el resumen (plan-frontend F6, tarea 5): para los dos roles, también en
// un archivado, con confirmación. Tras el 204 se vuelve al listado; un 422 `LAST_OWNER` se muestra
// como mensaje.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';

import { useLeaveProject } from '../../application';
import { membershipErrorMessage } from '../projectErrors';
import { projectsTexts } from '../texts';

import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';

const texts = projectsTexts.leave;

interface LeaveProjectSectionProps {
  readonly projectId: string;
  readonly owner: boolean;
}

export function LeaveProjectSection({ projectId, owner }: LeaveProjectSectionProps) {
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const leave = useLeaveProject(projectId, () => {
    toast.success(texts.success);
    void navigate('/projects', { replace: true });
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{texts.title}</CardTitle>
        <CardDescription>{owner ? texts.ownerDescription : texts.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col">
        <Button variant="outline" className="self-start" disabled={leave.isPending} onClick={() => setConfirming(true)}>
          {texts.submit}
        </Button>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={texts.confirmTitle}
          description={texts.confirmDescription}
          confirmLabel={texts.confirm}
          cancelLabel={texts.cancel}
          onConfirm={() => leave.mutate(undefined, { onError: (error) => toast.error(membershipErrorMessage(error)) })}
        />
      </CardContent>
    </Card>
  );
}
