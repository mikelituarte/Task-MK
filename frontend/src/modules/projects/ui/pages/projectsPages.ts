// Páginas del módulo projects. Solo las importa `app/router`, con carga diferida (D-35): todas van
// en el mismo chunk del módulo. `modules/projects/index.ts` no las exporta.
export { InvitationsPage } from './InvitationsPage';
export { ProjectOverviewPage } from './ProjectOverviewPage';
export { ProjectSettingsPage } from './ProjectSettingsPage';
export { ProjectsPage } from './ProjectsPage';
