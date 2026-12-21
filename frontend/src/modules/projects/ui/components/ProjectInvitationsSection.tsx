// Invitaciones pendientes del proyecto en los ajustes (plan-frontend F6, tareas 3 y 6). Solo
// `owner`; también en un archivado, donde se pueden cancelar (tabla de §7.3). Cancelar pide
// confirmación. Página en estado local: los ajustes tienen varias tablas y la URL sería ambigua.
import { useState } from 'react';
import { toast } from 'sonner';

import { formatDate } from '@/shared/lib';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { ErrorState } from '@/shared/ui/ErrorState';
import { LoadingState } from '@/shared/ui/LoadingState';
import { Pagination, totalPagesOf } from '@/shared/ui/Pagination';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';

import { useCancelInvitation, useProjectInvitations } from '../../application';
import type { ProjectInvitation } from '../../domain';
import { membershipErrorMessage } from '../projectErrors';
import { projectsTexts } from '../texts';

import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { RoleBadge } from './RoleBadge';

const texts = projectsTexts.pendingInvitations;

export const EXPIRY_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

export function ProjectInvitationsSection({ projectId }: { readonly projectId: string }) {
  const [page, setPage] = useState(1);
  const [cancelling, setCancelling] = useState<ProjectInvitation | null>(null);
  const query = useProjectInvitations(projectId, page);
  const cancel = useCancelInvitation(projectId);

  // Página que se ha quedado vacía al cancelar: se vuelve a la última con datos.
  const result = query.isPlaceholderData ? undefined : query.data;
  const lastPage = result ? totalPagesOf(result.meta.total, result.meta.pageSize) : 1;
  // Se ajusta durante el render (patrón de React para estado derivado), sin un efecto.
  if (result !== undefined && result.data.length === 0 && page > lastPage) {
    setPage(lastPage);
  }

  const confirmCancel = (invitation: ProjectInvitation) =>
    cancel.mutate(invitation.id, {
      onSuccess: () => toast.success(texts.cancelled),
      onError: (error) => toast.error(membershipErrorMessage(error)),
    });

  const renderBody = () => {
    if (query.data === undefined) {
      return query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <LoadingState />;
    }
    if (query.data.meta.total === 0) {
      return <p className="text-sm text-muted-foreground">{texts.empty}</p>;
    }
    return (
      <div className="flex flex-col gap-4">
        <Table>
          <TableCaption className="sr-only">{texts.caption}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{texts.columns.email}</TableHead>
              <TableHead>{texts.columns.role}</TableHead>
              <TableHead>{texts.columns.expiresAt}</TableHead>
              <TableHead>
                <span className="sr-only">{texts.columns.actions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data.data.map((invitation) => (
              <TableRow key={invitation.id}>
                <TableCell>{invitation.email}</TableCell>
                <TableCell>
                  <RoleBadge role={invitation.role} />
                </TableCell>
                <TableCell>{formatDate(invitation.expiresAt, EXPIRY_FORMAT)}</TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={texts.cancelOf(invitation.email)}
                    disabled={cancel.isPending}
                    onClick={() => setCancelling(invitation)}
                  >
                    {texts.cancel}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {query.data.meta.total > query.data.meta.pageSize ? (
          <Pagination
            page={page}
            pageSize={query.data.meta.pageSize}
            total={query.data.meta.total}
            onPageChange={setPage}
          />
        ) : null}
      </div>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{texts.title}</CardTitle>
        <CardDescription>{texts.description}</CardDescription>
      </CardHeader>
      <CardContent>
        {renderBody()}
        <ConfirmDialog
          open={cancelling !== null}
          onOpenChange={(open) => (open ? undefined : setCancelling(null))}
          title={texts.confirmTitle}
          description={texts.confirmDescription}
          confirmLabel={texts.confirm}
          cancelLabel={texts.keep}
          onConfirm={() => {
            if (cancelling) {
              confirmCancel(cancelling);
            }
          }}
        />
      </CardContent>
    </Card>
  );
}
