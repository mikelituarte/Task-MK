// Listado de proyectos (plan-frontend F5, tarea 4): paginado, con distintivo de archivado y acceso a
// crear. La página vive en la URL (D-02): `?page=N`, sin `page` para la primera.
import { Link } from 'react-router-dom';

import { formatDate } from '@/shared/lib';
import { EmptyState } from '@/shared/ui/EmptyState';
import { ErrorState } from '@/shared/ui/ErrorState';
import { LoadingState } from '@/shared/ui/LoadingState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Pagination } from '@/shared/ui/Pagination';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';

import { useProjectPermissions, useProjects } from '../../application';
import type { Project } from '../../domain';
import { ArchivedBadge } from '../components/ArchivedBadge';
import { CreateProjectDialog } from '../components/CreateProjectDialog';
import { RoleBadge } from '../components/RoleBadge';
import { useClampToLastPage, usePageParam } from '../usePageParam';
import { projectsTexts } from '../texts';

const texts = projectsTexts.list;

function ProjectRow({ project }: { readonly project: Project }) {
  const { role } = useProjectPermissions(project);
  return (
    <TableRow>
      <TableCell className="font-mono">{project.key}</TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/projects/${project.id}`} className="font-medium underline-offset-4 hover:underline">
            {project.name}
          </Link>
          {project.archived ? <ArchivedBadge /> : null}
        </div>
      </TableCell>
      <TableCell>{role ? <RoleBadge role={role} /> : null}</TableCell>
      <TableCell>{project.members.length}</TableCell>
      <TableCell>{formatDate(project.createdAt)}</TableCell>
    </TableRow>
  );
}

export function ProjectsPage() {
  const { page, goTo } = usePageParam();
  const query = useProjects(page);
  useClampToLastPage(page, query);

  return (
    <section>
      <PageHeader title={texts.title} description={texts.description} actions={<CreateProjectDialog />} />
      {query.data === undefined ? (
        query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingState />
        )
      ) : query.data.meta.total === 0 ? (
        <EmptyState title={texts.emptyTitle} description={texts.emptyDescription} />
      ) : (
        <div className="flex flex-col gap-4">
          <Table>
            <TableCaption className="sr-only">{texts.caption}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{texts.columns.key}</TableHead>
                <TableHead>{texts.columns.name}</TableHead>
                <TableHead>{texts.columns.role}</TableHead>
                <TableHead>{texts.columns.members}</TableHead>
                <TableHead>{texts.columns.createdAt}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.data.map((project) => (
                <ProjectRow key={project.id} project={project} />
              ))}
            </TableBody>
          </Table>
          <Pagination
            page={page}
            pageSize={query.data.meta.pageSize}
            total={query.data.meta.total}
            onPageChange={goTo}
          />
        </div>
      )}
    </section>
  );
}
