import type { Db } from 'mongodb';

import type { Clock } from '#src/shared/application/Clock.js';
import type { IdGenerator } from '#src/shared/application/IdGenerator.js';
import type { SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';

import { ChangeTaskStatus } from '#src/modules/tasks/application/ChangeTaskStatus.js';
import { CreateTask } from '#src/modules/tasks/application/CreateTask.js';
import { DeleteTask } from '#src/modules/tasks/application/DeleteTask.js';
import { GetTask } from '#src/modules/tasks/application/GetTask.js';
import { ListTasks } from '#src/modules/tasks/application/ListTasks.js';
import { TaskAccessGuard } from '#src/modules/tasks/application/TaskAccessGuard.js';
import { UpdateTask } from '#src/modules/tasks/application/UpdateTask.js';
import type { ProjectMembershipChecker } from '#src/modules/tasks/domain/ports.js';
import { createTaskRoutes } from '#src/modules/tasks/infrastructure/http/taskRoutes.js';
import { MongoTaskCodeSequence } from '#src/modules/tasks/infrastructure/persistence/MongoTaskCodeSequence.js';
import {
  MongoTaskRepository,
  MongoUnscopedTaskLookup,
} from '#src/modules/tasks/infrastructure/persistence/MongoTaskRepository.js';

export type { ProjectMembership, ProjectMembershipChecker } from '#src/modules/tasks/domain/ports.js';
export { TASK_PATHS } from '#src/modules/tasks/infrastructure/http/taskRoutes.js';

export interface TasksModuleDependencies {
  db: Db;
  clock: Clock;
  ids: IdGenerator;
  securityEvents: SecurityEventLogger;
  /** Puerto de `tasks` implementado sobre el repositorio de `projects` en la composición (§3.5). */
  memberships: ProjectMembershipChecker;
  /** Cuota de tareas por proyecto; por defecto 10 000 (§8.5). Los tests la inyectan más baja. */
  taskQuota?: number;
}

export interface TasksModule {
  routes: RouteModule;
}

/**
 * Composición del módulo `tasks` (plan-backend §3.3, regla 6): inyección manual. Es el único
 * sitio, junto al guard, que conoce el puerto interno de lectura sin actor (§3.6).
 */
export const createTasksModule = (deps: TasksModuleDependencies): TasksModule => {
  const { clock, memberships, securityEvents: events } = deps;
  const tasks = new MongoTaskRepository(deps.db);
  const guard = new TaskAccessGuard(new MongoUnscopedTaskLookup(deps.db), memberships, events);
  return {
    routes: createTaskRoutes({
      createTask: new CreateTask({
        guard,
        tasks,
        sequence: new MongoTaskCodeSequence(deps.db),
        memberships,
        ids: deps.ids,
        clock,
        ...(deps.taskQuota === undefined ? {} : { quota: deps.taskQuota }),
      }),
      listTasks: new ListTasks(guard, tasks),
      getTask: new GetTask(guard),
      updateTask: new UpdateTask({ guard, tasks, memberships, clock }),
      changeTaskStatus: new ChangeTaskStatus({ guard, tasks, clock }),
      deleteTask: new DeleteTask({ guard, tasks, events, clock }),
    }),
  };
};
