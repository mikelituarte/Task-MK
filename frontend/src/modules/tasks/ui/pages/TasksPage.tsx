// Tareas de un proyecto (plan-frontend F7, tarea 5): filtros en la URL, tabla o Kanban y el panel de
// detalle en la ruta anidada (`<Outlet />`, que recibe el proyecto por contexto).
//
// Un 404 del proyecto se muestra como «no encontrado» sin indicar el motivo (`TaskProjectGate`). En un
// proyecto archivado no hay ninguna acción de escritura y se muestra `ArchivedProjectNotice`.
import { Suspense } from 'react';
import { Link, Outlet, useParams } from 'react-router-dom';

import { useProjectPermissions, type Project } from '@/modules/projects';
import { PageHeader } from '@/shared/ui/PageHeader';

import { useTaskViewStore } from '../../application';
import { ArchivedProjectNotice } from '../components/ArchivedProjectNotice';
import { CreateTaskDialog } from '../components/CreateTaskDialog';
import { TaskBoard } from '../components/TaskBoard';
import { TaskFiltersBar } from '../components/TaskFiltersBar';
import { TaskProjectGate } from '../components/TaskProjectGate';
import { TaskTable } from '../components/TaskTable';
import { ViewToggle } from '../components/ViewToggle';
import { tasksTexts } from '../texts';
import { useTaskFilters } from '../useTaskFilters';

const texts = tasksTexts.list;

function ProjectTasks({ project }: { readonly project: Project }) {
  const permissions = useProjectPermissions(project);
  const view = useTaskViewStore((state) => state.view);
  const { filters, change, setSearch, setPage, clear } = useTaskFilters();

  return (
    <section>
      <PageHeader
        title={texts.title}
        description={texts.description(project.name)}
        actions={permissions.canWrite ? <CreateTaskDialog project={project} /> : null}
      />
      <nav className="-mt-4 mb-4 text-sm">
        <Link to={`/projects/${project.id}`} className="text-muted-foreground underline-offset-4 hover:underline">
          {project.name}
        </Link>
      </nav>
      {project.archived ? <ArchivedProjectNotice owner={permissions.isOwner} /> : null}
      <TaskFiltersBar project={project} filters={filters} change={change} setSearch={setSearch} clear={clear} />
      <div className="mb-4">
        <ViewToggle
          onChange={(next) => {
            if (next === 'kanban' && filters.page !== 1) {
              setPage(1, true);
            }
          }}
        />
      </div>
      {view === 'kanban' ? (
        <TaskBoard project={project} filters={filters} canWrite={permissions.canWrite} />
      ) : (
        <TaskTable
          project={project}
          filters={filters}
          canWrite={permissions.canWrite}
          change={change}
          setPage={setPage}
        />
      )}
      <Suspense fallback={null}>
        <Outlet context={project} />
      </Suspense>
    </section>
  );
}

export function TasksPage() {
  const projectId = useParams()['projectId'] ?? '';
  return <TaskProjectGate projectId={projectId}>{(project) => <ProjectTasks project={project} />}</TaskProjectGate>;
}
