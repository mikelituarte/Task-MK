// Páginas del módulo tasks. Solo las importa `app/router`, con carga diferida (D-35): todas van en
// el mismo chunk del módulo. `modules/tasks/index.ts` no las exporta.
export { TaskDetailPage } from './TaskDetailPage';
export { TasksPage } from './TasksPage';
