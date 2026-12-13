// Rutas de la aplicación (plan-frontend F3, tarea 3).
//
// Las páginas se cargan con `React.lazy` desde `modules/<ctx>/ui/pages` (D-35): cada módulo
// genera un chunk propio y su `index.ts` no exporta páginas.
import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';

import { AppLayout } from '@/app/layouts/AppLayout';
import { AuthLayout } from '@/app/layouts/AuthLayout';
import { LoadingState } from '@/shared/ui/LoadingState';

import { NotFoundPage } from './NotFoundPage';
import { ProtectedRoute } from './ProtectedRoute';
import { PublicOnlyRoute } from './PublicOnlyRoute';
import { RouteErrorBoundary } from './RouteErrorBoundary';

const authPages = () => import('@/modules/auth/ui/pages/authPages');
const projectsPages = () => import('@/modules/projects/ui/pages/projectsPages');
const tasksPages = () => import('@/modules/tasks/ui/pages/tasksPages');

// Sin `export default` (§3.6): `React.lazy` recibe el componente con nombre como `default`.
const LoginPage = lazy(() => authPages().then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => authPages().then((m) => ({ default: m.RegisterPage })));
const ResetPasswordPage = lazy(() => authPages().then((m) => ({ default: m.ResetPasswordPage })));
const AccountPage = lazy(() => authPages().then((m) => ({ default: m.AccountPage })));
const ProjectsPage = lazy(() => projectsPages().then((m) => ({ default: m.ProjectsPage })));
const ProjectOverviewPage = lazy(() => projectsPages().then((m) => ({ default: m.ProjectOverviewPage })));
const ProjectSettingsPage = lazy(() => projectsPages().then((m) => ({ default: m.ProjectSettingsPage })));
const InvitationsPage = lazy(() => projectsPages().then((m) => ({ default: m.InvitationsPage })));
const TasksPage = lazy(() => tasksPages().then((m) => ({ default: m.TasksPage })));
const TaskDetailPage = lazy(() => tasksPages().then((m) => ({ default: m.TaskDetailPage })));

// Página de componentes, solo en desarrollo (`/dev/ui`, sin guards). En el build de producción
// `import.meta.env.DEV` es `false`: la ruta y su chunk desaparecen.
export const DEV_UI_PATH = 'dev/ui';
const ComponentShowcasePage = import.meta.env.DEV
  ? lazy(() => import('@/app/dev/ComponentShowcasePage').then((m) => ({ default: m.ComponentShowcasePage })))
  : null;
const devRoutes: RouteObject[] = ComponentShowcasePage
  ? [
      {
        path: DEV_UI_PATH,
        element: (
          <Suspense fallback={<LoadingState />}>
            <ComponentShowcasePage />
          </Suspense>
        ),
      },
    ]
  : [];

export const appRoutes: RouteObject[] = [
  {
    path: '/',
    errorElement: <RouteErrorBoundary />,
    children: [
      { index: true, element: <Navigate to="/projects" replace /> },
      {
        element: <PublicOnlyRoute />,
        children: [
          {
            element: <AuthLayout />,
            children: [
              {
                errorElement: <RouteErrorBoundary />,
                children: [
                  { path: 'login', element: <LoginPage /> },
                  // El token de invitación o de restablecimiento llega en el fragmento (`#token=…`).
                  { path: 'register', element: <RegisterPage /> },
                  { path: 'reset-password', element: <ResetPasswordPage /> },
                ],
              },
            ],
          },
        ],
      },
      {
        element: <ProtectedRoute />,
        children: [
          {
            element: <AppLayout />,
            children: [
              {
                errorElement: <RouteErrorBoundary />,
                children: [
                  { path: 'account', element: <AccountPage /> },
                  { path: 'invitations', element: <InvitationsPage /> },
                  { path: 'projects', element: <ProjectsPage /> },
                  { path: 'projects/:projectId', element: <ProjectOverviewPage /> },
                  {
                    path: 'projects/:projectId/tasks',
                    element: <TasksPage />,
                    children: [{ path: ':taskId', element: <TaskDetailPage /> }],
                  },
                  { path: 'projects/:projectId/settings', element: <ProjectSettingsPage /> },
                ],
              },
            ],
          },
        ],
      },
      ...devRoutes,
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(appRoutes);
}
