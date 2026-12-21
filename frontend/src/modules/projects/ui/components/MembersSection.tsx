// Miembros en los ajustes (plan-frontend F6, tareas 2, 4 y 6). Solo `owner`: la página no la pinta
// para un `member`.
//
// - Cambio de rol con un `Select` por fila; se oculta en un proyecto archivado (tabla de §7.3).
// - Quitar, con confirmación, también en un archivado. No aparece en la fila propia: para salir se
//   usa «Abandonar» en el resumen.
// - Degradarse a sí mismo pide confirmación y lleva al resumen: ya no se pueden ver los ajustes.
// - El `email` solo aparece si la respuesta lo incluye (SEC-017).
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { useSession } from '@/modules/auth';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';

import { useChangeMemberRole, useRemoveMember, type ChangeMemberRoleInput } from '../../application';
import type { Project, ProjectMember, ProjectRole } from '../../domain';
import { membershipErrorMessage } from '../projectErrors';
import { projectsTexts } from '../texts';

import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { RoleBadge } from './RoleBadge';
import { RoleSelect } from './RoleSelect';

const texts = projectsTexts.members;

export function MembersSection({ project }: { readonly project: Project }) {
  const { user } = useSession();
  const navigate = useNavigate();
  const [demoting, setDemoting] = useState<ChangeMemberRoleInput | null>(null);
  const [removing, setRemoving] = useState<ProjectMember | null>(null);
  const isSelf = (member: ProjectMember) => member.userId === user?.id;

  const changeRole = useChangeMemberRole(project.id, async (_project, { userId, role }) => {
    if (userId === user?.id && role === 'member') {
      toast.success(texts.demoted);
      await navigate(`/projects/${project.id}`, { replace: true });
    }
  });
  const remove = useRemoveMember(project.id);

  const applyRole = (input: ChangeMemberRoleInput) =>
    changeRole.mutate(input, {
      onSuccess: () => {
        if (input.userId !== user?.id) {
          toast.success(texts.roleChanged);
        }
      },
      onError: (error) => toast.error(membershipErrorMessage(error)),
    });

  const onRoleChange = (member: ProjectMember, role: ProjectRole) => {
    if (role === member.role) {
      return;
    }
    if (isSelf(member) && role === 'member') {
      setDemoting({ userId: member.userId, role });
      return;
    }
    applyRole({ userId: member.userId, role });
  };

  const confirmRemove = (member: ProjectMember) =>
    remove.mutate(member.userId, {
      onSuccess: () => toast.success(texts.removed),
      onError: (error) => toast.error(membershipErrorMessage(error)),
    });

  const showEmail = project.members.some((member) => member.email !== undefined);
  const canChangeRoles = !project.archived;
  const busy = changeRole.isPending || remove.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{texts.title}</CardTitle>
        <CardDescription>{project.archived ? texts.archivedDescription : texts.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableCaption className="sr-only">{texts.caption}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{texts.columns.name}</TableHead>
              {showEmail ? <TableHead>{texts.columns.email}</TableHead> : null}
              <TableHead>{texts.columns.role}</TableHead>
              <TableHead>
                <span className="sr-only">{texts.columns.actions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {project.members.map((member) => (
              <TableRow key={member.userId}>
                <TableCell>
                  {member.name}
                  {isSelf(member) ? <span className="ml-1 text-muted-foreground">{texts.you}</span> : null}
                </TableCell>
                {showEmail ? <TableCell>{member.email ?? ''}</TableCell> : null}
                <TableCell>
                  {canChangeRoles ? (
                    <RoleSelect
                      size="sm"
                      value={member.role}
                      aria-label={texts.roleOf(member.name)}
                      disabled={busy}
                      onValueChange={(role) => onRoleChange(member, role)}
                    />
                  ) : (
                    <RoleBadge role={member.role} />
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {isSelf(member) ? null : (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={texts.removeOf(member.name)}
                      disabled={busy}
                      onClick={() => setRemoving(member)}
                    >
                      {texts.remove}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ConfirmDialog
          open={removing !== null}
          onOpenChange={(open) => (open ? undefined : setRemoving(null))}
          title={texts.removeConfirmTitle}
          description={texts.removeConfirmDescription}
          confirmLabel={texts.removeConfirm}
          cancelLabel={texts.cancel}
          onConfirm={() => {
            if (removing) {
              confirmRemove(removing);
            }
          }}
        />
        <ConfirmDialog
          open={demoting !== null}
          onOpenChange={(open) => (open ? undefined : setDemoting(null))}
          title={texts.demoteConfirmTitle}
          description={texts.demoteConfirmDescription}
          confirmLabel={texts.demoteConfirm}
          cancelLabel={texts.cancel}
          onConfirm={() => {
            if (demoting) {
              applyRole(demoting);
            }
          }}
        />
      </CardContent>
    </Card>
  );
}
