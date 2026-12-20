// Ajustes del proyecto (plan-frontend F5 y F6; D-36): edición de `name` y `description`, miembros,
// invitar, invitaciones pendientes, archivar y desarchivar. Solo `owner`; un `member` ve la falta de
// permiso con enlace al resumen. En un proyecto archivado (tabla de §7.3) se ocultan la edición,
// invitar y cambiar roles; siguen quitar miembros, cancelar invitaciones y desarchivar.
import { Link } from 'react-router-dom';

import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { PageHeader } from '@/shared/ui/PageHeader';

import { useProjectPermissions } from '../../application';
import type { Project } from '../../domain';
import { ArchivedNotice } from '../components/ArchivedNotice';
import { ArchiveProjectSection } from '../components/ArchiveProjectSection';
import { InviteMemberSection } from '../components/InviteMemberSection';
import { MembersSection } from '../components/MembersSection';
import { ProjectForbidden } from '../components/ProjectForbidden';
import { ProjectGate } from '../components/ProjectGate';
import { ProjectInvitationsSection } from '../components/ProjectInvitationsSection';
import { EditProjectForm } from '../forms/EditProjectForm';
import { projectsTexts } from '../texts';
import { useProjectIdParam } from '../useProjectIdParam';

const texts = projectsTexts.settings;

function ProjectSettings({ project }: { readonly project: Project }) {
  const { isOwner, canWrite } = useProjectPermissions(project);
  if (!isOwner) {
    return <ProjectForbidden projectId={project.id} />;
  }
  return (
    <section className="max-w-3xl">
      <PageHeader
        title={texts.title}
        description={project.name}
        actions={
          <Button asChild variant="outline">
            <Link to={`/projects/${project.id}`}>{texts.back}</Link>
          </Button>
        }
      />
      {project.archived ? <ArchivedNotice owner /> : null}
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{texts.edit.title}</CardTitle>
            <CardDescription>{texts.edit.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <EditProjectForm project={project} readOnly={!canWrite} />
          </CardContent>
        </Card>
        <MembersSection project={project} />
        {canWrite ? <InviteMemberSection projectId={project.id} /> : null}
        <ProjectInvitationsSection projectId={project.id} />
        <ArchiveProjectSection project={project} />
      </div>
    </section>
  );
}

export function ProjectSettingsPage() {
  const projectId = useProjectIdParam();
  return <ProjectGate projectId={projectId}>{(project) => <ProjectSettings project={project} />}</ProjectGate>;
}
