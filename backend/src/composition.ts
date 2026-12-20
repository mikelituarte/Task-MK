import type { Db } from 'mongodb';

import type { AppDependencies } from '#src/app.js';
import { createAuthModule, createUserLookup, type AuthModuleDependencies } from '#src/modules/auth/index.js';
import { createProjectMembershipLookup, createProjectsModule } from '#src/modules/projects/index.js';
import { createTasksModule } from '#src/modules/tasks/index.js';
import { createRateLimiter } from '#src/shared/infrastructure/http/middlewares/rateLimit.js';

export interface ApiCompositionDependencies extends AuthModuleDependencies {
  db: Db;
  /** Cuota de proyectos por usuario; por defecto la de §8.5. */
  projectQuota?: number;
  /** Cuota de miembros por proyecto; por defecto la de §8.5. */
  memberQuota?: number;
  /** Cuota de tareas por proyecto; por defecto la de §8.5. */
  taskQuota?: number;
}

export type ApiComposition = Pick<AppDependencies, 'modules' | 'guards' | 'sessionReader' | 'generalRateLimitExempt'>;

/**
 * Composición de los módulos de la API (plan-backend §3.3, regla 6). Crea primero los
 * adaptadores que dependen solo de `Db` y los cruza entre módulos a través de sus `index.ts`:
 * el `UserDirectory` de `projects` se implementa con el repositorio de `auth`, y el
 * `ProjectMembershipChecker` de `tasks`, con el de `projects`.
 */
export const composeApi = async (deps: ApiCompositionDependencies): Promise<ApiComposition> => {
  const auth = await createAuthModule(deps);
  const projects = createProjectsModule({
    db: deps.db,
    clock: deps.clock,
    securityEvents: deps.securityEvents,
    userDirectory: createUserLookup(deps.db),
    ...(deps.projectQuota === undefined ? {} : { projectQuota: deps.projectQuota }),
    ...(deps.memberQuota === undefined ? {} : { memberQuota: deps.memberQuota }),
  });
  // `ProjectMembershipChecker` de `tasks`, implementado con el repositorio de `projects` (§3.5).
  const tasks = createTasksModule({
    db: deps.db,
    clock: deps.clock,
    ids: deps.ids,
    securityEvents: deps.securityEvents,
    memberships: createProjectMembershipLookup(deps.db),
    ...(deps.taskQuota === undefined ? {} : { taskQuota: deps.taskQuota }),
  });
  // Límite `invitations` (§8.5): 20/h por usuario, no por IP. Va tras autenticación y CSRF, así
  // que cuenta toda petición con sesión y CSRF válidos, también las que acaban en 4xx.
  const invitations = createRateLimiter(
    {
      name: 'invitations',
      rule: deps.rateLimits.invitations,
      keyGenerator: (req) => `user:${req.actor?.userId ?? ''}`,
    },
    { logger: deps.logger, securityEvents: deps.securityEvents },
  );
  return {
    modules: [auth.routes, projects.routes, tasks.routes],
    guards: { ...auth.guards, limiters: { ...auth.guards.limiters, invitations } },
    sessionReader: auth.sessionReader,
    generalRateLimitExempt: auth.generalRateLimitExempt,
  };
};
