// Mis invitaciones (`/invitations`, plan-frontend F6, tarea 5; D-18). Cada invitación muestra
// `projectName`, `role`, `invitedByName` y `expiresAt`, como texto, con aceptar y rechazar.
//
// - Aceptar: toast con «Abrir proyecto»; se queda en la página, porque puede haber más.
// - Rechazar pide confirmación: no se puede deshacer sin otra invitación.
// - Un 422 `PROJECT_ARCHIVED` o `QUOTA_EXCEEDED` al aceptar se muestra junto a la invitación, que
//   sigue en la lista. Un 404 `INVITATION_NOT_FOUND` (cancelada o caducada) muestra un toast y la
//   invitación desaparece al recargar la lista.
// - La página vive en la URL (D-02); la primera la comparte el indicador de `AppLayout`.
import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { isAppError } from '@/shared/domain';
import { formatDate } from '@/shared/lib';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/EmptyState';
import { ErrorState } from '@/shared/ui/ErrorState';
import { LoadingState } from '@/shared/ui/LoadingState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Pagination } from '@/shared/ui/Pagination';

import { useAcceptInvitation, useDeclineInvitation, useMyInvitations } from '../../application';
import { PROJECT_ERROR_CODES, type MyInvitation } from '../../domain';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EXPIRY_FORMAT } from '../components/ProjectInvitationsSection';
import { RoleBadge } from '../components/RoleBadge';
import { myInvitationErrorMessage } from '../projectErrors';
import { projectsTexts } from '../texts';
import { useClampToLastPage, usePageParam } from '../usePageParam';

const texts = projectsTexts.myInvitations;

const isGone = (error: unknown) => isAppError(error) && error.code === PROJECT_ERROR_CODES.invitationNotFound;

interface InvitationCardProps {
  readonly invitation: MyInvitation;
  readonly onOpenProject: (projectId: string) => void;
}

function InvitationCard({ invitation, onOpenProject }: InvitationCardProps) {
  const titleId = useId();
  const accept = useAcceptInvitation();
  const decline = useDeclineInvitation();
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const busy = accept.isPending || decline.isPending;

  // `mutateAsync`: la tarjeta desaparece al recargar la lista, y el toast debe salir igualmente.
  const onAccept = async () => {
    setMessage(null);
    try {
      const project = await accept.mutateAsync(invitation.id);
      toast.success(texts.accepted, { action: { label: texts.open, onClick: () => onOpenProject(project.id) } });
    } catch (error) {
      if (isGone(error)) {
        toast.error(texts.gone);
      } else {
        setMessage(myInvitationErrorMessage(error));
      }
    }
  };

  const onDecline = async () => {
    setMessage(null);
    try {
      await decline.mutateAsync(invitation.id);
      toast.success(texts.declined);
    } catch (error) {
      if (isGone(error)) {
        toast.error(texts.gone);
      } else {
        setMessage(myInvitationErrorMessage(error));
      }
    }
  };

  return (
    <li>
      <Card aria-labelledby={titleId}>
        <CardHeader>
          <CardTitle id={titleId}>{invitation.projectName}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{texts.invitedBy}</dt>
            <dd>{invitation.invitedByName}</dd>
            <dt className="text-muted-foreground">{texts.role}</dt>
            <dd>
              <RoleBadge role={invitation.role} />
            </dd>
            <dt className="text-muted-foreground">{texts.expiresAt}</dt>
            <dd>{formatDate(invitation.expiresAt, EXPIRY_FORMAT)}</dd>
          </dl>
          {message ? (
            <p role="alert" className="text-sm text-destructive">
              {message}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void onAccept()}>
              {accept.isPending ? texts.accepting : texts.accept}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => setConfirming(true)}>
              {texts.decline}
            </Button>
          </div>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={texts.declineConfirmTitle}
            description={texts.declineConfirmDescription}
            confirmLabel={texts.declineConfirm}
            cancelLabel={texts.cancel}
            onConfirm={() => void onDecline()}
          />
        </CardContent>
      </Card>
    </li>
  );
}

export function InvitationsPage() {
  const navigate = useNavigate();
  const { page, goTo } = usePageParam();
  const query = useMyInvitations(page);
  useClampToLastPage(page, query);

  const renderBody = () => {
    if (query.data === undefined) {
      return query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <LoadingState />;
    }
    if (query.data.meta.total === 0) {
      return <EmptyState title={texts.emptyTitle} description={texts.emptyDescription} />;
    }
    return (
      <div className="flex flex-col gap-4">
        <ul aria-label={texts.listLabel} className="flex flex-col gap-4">
          {query.data.data.map((invitation) => (
            <InvitationCard
              key={invitation.id}
              invitation={invitation}
              onOpenProject={(projectId) => void navigate(`/projects/${projectId}`)}
            />
          ))}
        </ul>
        {query.data.meta.total > query.data.meta.pageSize ? (
          <Pagination
            page={page}
            pageSize={query.data.meta.pageSize}
            total={query.data.meta.total}
            onPageChange={goTo}
          />
        ) : null}
      </div>
    );
  };

  return (
    <section className="max-w-3xl">
      <PageHeader title={texts.title} description={texts.description} />
      {renderBody()}
    </section>
  );
}
