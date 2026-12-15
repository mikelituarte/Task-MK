// Listado de proyectos (plan-frontend F5, tarea 4): paginado, con distintivo de archivado y acceso a
// crear. La página vive en la URL (D-02): `?page=N`, sin `page` para la primera.
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { formatDate } from '@/shared/lib';
import { EmptyState } from '@/shared/ui/EmptyState';
import { ErrorState } from '@/shared/ui/ErrorState';
import { LoadingState } from '@/shared/ui/LoadingState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Pagination, totalPagesOf } from '@/shared/ui/Pagination';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';

import { useProjectPermissions, useProjects } from '../../application';
import type { Project } from '../../domain';
import { ArchivedBadge } from '../components/ArchivedBadge';
import { CreateProjectDialog } from '../components/CreateProjectDialog';
import { RoleBadge } from '../components/RoleBadge';
import { parsePageParam, withPage } from '../pageParam';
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
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePageParam(searchParams.get('page'));
  const query = useProjects(page);

  const goTo = (target: number) => setSearchParams((params) => withPage(params, target));

  // Página fuera de rango (vacía con proyectos): se sustituye por la última con datos.
  const result = query.isPlaceholderData ? undefined : query.data;
  const lastPage = result ? totalPagesOf(result.meta.total, result.meta.pageSize) : 1;
  const outOfRange = result !== undefined && result.data.length === 0 && result.meta.total > 0 && page > lastPage;
  useEffect(() => {
    if (outOfRange) {
      void setSearchParams((params) => withPage(params, lastPage), { replace: true });
    }
  }, [outOfRange, lastPage, setSearchParams]);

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
            onPageChange={(target) => void goTo(target)}
          />
        </div>
      )}
    </section>
  );
}
