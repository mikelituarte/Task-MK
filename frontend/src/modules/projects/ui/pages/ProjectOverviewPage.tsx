// Resumen del proyecto (plan-frontend F5, tarea 4; D-34): datos, miembros y enlaces a tareas y
// ajustes. Sin recuentos. El `email` de un miembro solo aparece si la respuesta lo incluye (SEC-017).
// Incluye «Abandonar» para los dos roles, también en un archivado (F6, tarea 5).
import { Link } from 'react-router-dom';

import { useSession } from '@/modules/auth';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';

import { useProjectPermissions } from '../../application';
import type { Project } from '../../domain';
import { ArchivedBadge } from '../components/ArchivedBadge';
import { ArchivedNotice } from '../components/ArchivedNotice';
import { LeaveProjectSection } from '../components/LeaveProjectSection';
import { ProjectGate } from '../components/ProjectGate';
import { RoleBadge } from '../components/RoleBadge';
import { projectsTexts } from '../texts';
import { useProjectIdParam } from '../useProjectIdParam';

const texts = projectsTexts.overview;

function MembersTable({ project }: { readonly project: Project }) {
  const { user } = useSession();
  const showEmail = project.members.some((member) => member.email !== undefined);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{texts.columns.name}</TableHead>
          {showEmail ? <TableHead>{texts.columns.email}</TableHead> : null}
          <TableHead>{texts.columns.role}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {project.members.map((member) => (
          <TableRow key={member.userId}>
            <TableCell>
              {member.name}
              {member.userId === user?.id ? <span className="ml-1 text-muted-foreground">{texts.you}</span> : null}
            </TableCell>
            {showEmail ? <TableCell>{member.email ?? ''}</TableCell> : null}
            <TableCell>
              <RoleBadge role={member.role} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function ProjectOverview({ project }: { readonly project: Project }) {
  const { isOwner } = useProjectPermissions(project);
  return (
    <section>
      <PageHeader
        title={project.name}
        description={project.key}
        actions={
          <>
            <Button asChild variant="outline">
              <Link to={`/projects/${project.id}/tasks`}>{texts.tasks}</Link>
            </Button>
            {isOwner ? (
              <Button asChild variant="outline">
                <Link to={`/projects/${project.id}/settings`}>{texts.settings}</Link>
              </Button>
            ) : null}
          </>
        }
      />
      {project.archived ? <ArchivedNotice owner={isOwner} /> : null}
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {texts.title}
              {project.archived ? <ArchivedBadge /> : null}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {/* Texto plano: se conservan los saltos de línea, sin enlaces ni markdown. */}
            <p className="text-sm whitespace-pre-wrap">{project.description ?? texts.noDescription}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{texts.members}</CardTitle>
            <CardDescription>{texts.membersCount(project.members.length)}</CardDescription>
          </CardHeader>
          <CardContent>
            <MembersTable project={project} />
          </CardContent>
        </Card>
        <LeaveProjectSection projectId={project.id} owner={isOwner} />
      </div>
    </section>
  );
}

export function ProjectOverviewPage() {
  const projectId = useProjectIdParam();
  return <ProjectGate projectId={projectId}>{(project) => <ProjectOverview project={project} />}</ProjectGate>;
}
