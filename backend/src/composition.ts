import type { Db } from 'mongodb';

import type { AppDependencies } from '#src/app.js';
import { createAuthModule, createUserLookup, type AuthModuleDependencies } from '#src/modules/auth/index.js';
import { createProjectsModule } from '#src/modules/projects/index.js';

export interface ApiCompositionDependencies extends AuthModuleDependencies {
  db: Db;
  /** Cuota de proyectos por usuario; por defecto la de §8.5. */
  projectQuota?: number;
}

export type ApiComposition = Pick<AppDependencies, 'modules' | 'guards' | 'sessionReader' | 'generalRateLimitExempt'>;

/**
 * Composición de los módulos de la API (plan-backend §3.3, regla 6). Crea primero los
 * adaptadores que dependen solo de `Db` y los cruza entre módulos a través de sus `index.ts`:
 * el `UserDirectory` de `projects` se implementa con el repositorio de `auth`.
 */
export const composeApi = async (deps: ApiCompositionDependencies): Promise<ApiComposition> => {
  const auth = await createAuthModule(deps);
  const projects = createProjectsModule({
    db: deps.db,
    clock: deps.clock,
    securityEvents: deps.securityEvents,
    userDirectory: createUserLookup(deps.db),
    ...(deps.projectQuota === undefined ? {} : { projectQuota: deps.projectQuota }),
  });
  return {
    modules: [auth.routes, projects.routes],
    guards: auth.guards,
    sessionReader: auth.sessionReader,
    generalRateLimitExempt: auth.generalRateLimitExempt,
  };
};
