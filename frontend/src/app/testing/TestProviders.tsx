// Providers para los tests de `app` (rutas, layouts): React Query y módulos auth, projects y tasks falsos,
// inyectados por sus Context públicos (plan-frontend §6.2: sin mocks de módulos). No lo importa el
// código de la aplicación, así que no llega al build.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { AuthProvider, type AuthDependencies, type User } from '@/modules/auth';
import { ProjectsProvider, type Project, type ProjectsDependencies } from '@/modules/projects';
import { TasksProvider, type TasksDependencies } from '@/modules/tasks';
import { AppError } from '@/shared/domain';

type Repository = AuthDependencies['repository'];
type ProjectRepository = ProjectsDependencies['repository'];
type TaskRepository = TasksDependencies['repository'];

export const TEST_USER: User = { id: '0123456789abcdef01234567', email: 'ana@example.com', name: 'Ana' };

export const TEST_PROJECT: Project = {
  id: 'abcdefabcdefabcdefabcdef',
  key: 'WEB',
  name: 'Web corporativa',
  createdBy: TEST_USER.id,
  members: [{ userId: TEST_USER.id, name: TEST_USER.name, role: 'owner', email: TEST_USER.email }],
  archived: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const unavailable = () => Promise.reject(new AppError({ kind: 'network', message: 'sin red en el test' }));

export function createTestAuth(options: { hasSession?: boolean; repository?: Partial<Repository> } = {}) {
  let hasSession = options.hasSession ?? false;
  const listeners = new Set<() => void>();
  const setHasSession = (value: boolean) => {
    hasSession = value;
    listeners.forEach((listener) => listener());
  };
  const repository: Repository = {
    getCurrentUser: () => Promise.resolve(TEST_USER),
    login: unavailable,
    previewInvite: unavailable,
    register: unavailable,
    logout: () => Promise.resolve(),
    changePassword: unavailable,
    resetPassword: unavailable,
    revokeAllSessions: unavailable,
    deleteAccount: unavailable,
    ...options.repository,
  };
  const deps: AuthDependencies = {
    repository,
    session: {
      hasSession: () => hasSession,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      end: () => setHasSession(false),
    },
  };
  return { deps, setHasSession };
}

// Repositorio de proyectos con un único proyecto, `TEST_PROJECT`, y sin invitaciones; las escrituras
// no tienen red.
export function createTestProjects(repository: Partial<ProjectRepository> = {}): ProjectsDependencies {
  const notFound = () => Promise.reject(new AppError({ kind: 'notFound', status: 404, message: 'no encontrado' }));
  return {
    repository: {
      list: () => Promise.resolve({ data: [TEST_PROJECT], meta: { page: 1, pageSize: 20, total: 1 } }),
      get: (projectId) => (projectId === TEST_PROJECT.id ? Promise.resolve(TEST_PROJECT) : notFound()),
      create: unavailable,
      update: unavailable,
      archive: unavailable,
      unarchive: unavailable,
      invite: unavailable,
      listInvitations: unavailable,
      cancelInvitation: unavailable,
      // Sin invitaciones pendientes: el indicador de `AppLayout` no muestra número.
      listMyInvitations: () => Promise.resolve({ data: [], meta: { page: 1, pageSize: 100, total: 0 } }),
      acceptInvitation: unavailable,
      declineInvitation: unavailable,
      changeMemberRole: unavailable,
      removeMember: unavailable,
      leave: unavailable,
      ...repository,
    },
  };
}

// Repositorio de tareas sin tareas; las escrituras no tienen red.
export function createTestTasks(repository: Partial<TaskRepository> = {}): TasksDependencies {
  return {
    repository: {
      list: (_projectId, query) =>
        Promise.resolve({ data: [], meta: { page: query.page, pageSize: query.pageSize, total: 0 } }),
      get: () =>
        Promise.reject(
          new AppError({ kind: 'notFound', status: 404, code: 'TASK_NOT_FOUND', message: 'no encontrado' }),
        ),
      create: unavailable,
      update: unavailable,
      changeStatus: unavailable,
      remove: unavailable,
      ...repository,
    },
  };
}

interface TestProvidersProps {
  children: ReactNode;
  auth?: AuthDependencies;
  projects?: ProjectsDependencies;
  tasks?: TasksDependencies;
}

export function TestProviders({ children, auth, projects, tasks }: TestProvidersProps) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider value={auth ?? createTestAuth().deps}>
        <ProjectsProvider value={projects ?? createTestProjects()}>
          <TasksProvider value={tasks ?? createTestTasks()}>{children}</TasksProvider>
        </ProjectsProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
