// API pública del módulo tasks (plan-frontend §3.1). No exporta páginas (D-35), ni recuentos ni
// enlaces: el resumen del proyecto no muestra recuentos (D-34) y enlaza a las tareas por su ruta.
//
// Solo lo que `app` necesita para inyectar el repositorio, y los tipos del dominio.
import type { HttpClient } from '@/shared/infrastructure/http';

import type { TasksDependencies } from './application';
import { createAxiosTaskRepository } from './infrastructure';

export type { Task, TaskPriority, TaskStatus, TaskType } from './domain';
export { TasksProvider, type TasksDependencies } from './application';

// Dependencias reales del módulo sobre el cliente HTTP compartido.
export function createTasksDependencies(client: Pick<HttpClient, 'http'>): TasksDependencies {
  return { repository: createAxiosTaskRepository(client) };
}
