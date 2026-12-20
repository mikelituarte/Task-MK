// Tarjeta de invitación en los ajustes (plan-frontend F6, tarea 2). Solo `owner` y sin archivar.
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';

import { InviteMemberForm } from '../forms/InviteMemberForm';
import { projectsTexts } from '../texts';

const texts = projectsTexts.invite;

export function InviteMemberSection({ projectId }: { readonly projectId: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{texts.title}</CardTitle>
        <CardDescription>{texts.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <InviteMemberForm projectId={projectId} />
      </CardContent>
    </Card>
  );
}
