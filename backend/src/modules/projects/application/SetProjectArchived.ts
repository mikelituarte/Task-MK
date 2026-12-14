import type { Clock } from '#src/shared/application/Clock.js';
import type { AuditContext, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Id } from '#src/shared/domain/types.js';

import type { ProjectRepository } from '#src/modules/projects/domain/ports.js';

import type { ProjectAccessGuard } from '#src/modules/projects/application/ProjectAccessGuard.js';
import type { ProjectPresenter, ProjectView } from '#src/modules/projects/application/ProjectPresenter.js';

export interface SetProjectArchivedInput {
  actorId: Id;
  projectId: Id;
  audit: AuditContext;
}

export interface SetProjectArchivedDependencies {
  projects: ProjectRepository;
  guard: ProjectAccessGuard;
  presenter: ProjectPresenter;
  events: SecurityEventLogger;
  clock: Clock;
}

/**
 * Archivar y desarchivar (plan-backend F5, tarea 5): solo `owner`, idempotentes y 200 con el
 * proyecto (D-10). Si el estado ya era el pedido, no cambia `updatedAt` ni se emite el evento
 * (decisión de BE-F5): el evento registra un cambio de estado, no un intento.
 */
abstract class SetProjectArchived {
  protected abstract readonly archived: boolean;

  constructor(private readonly deps: SetProjectArchivedDependencies) {}

  async execute(input: SetProjectArchivedInput): Promise<ProjectView> {
    const { guard } = this.deps;
    const access = await guard.loadForMember(input.projectId, input.actorId);
    guard.requireOwner(access, input.actorId, input.audit);
    const updated = await this.deps.projects.setArchived(
      access.project.id,
      input.actorId,
      this.archived,
      this.deps.clock.now(),
    );
    if (updated !== null) {
      this.deps.events.log({
        event: this.archived ? 'project.archived' : 'project.unarchived',
        userId: input.actorId,
        ...input.audit,
        result: 'success',
        details: { projectId: updated.id },
      });
      return this.deps.presenter.presentOne(updated, input.actorId);
    }
    // Sin cambios: ya tenía ese estado, o una carrera lo ha cambiado. Se relee con el actor.
    const current = await guard.loadForMember(input.projectId, input.actorId);
    guard.requireOwner(current, input.actorId, input.audit);
    return this.deps.presenter.presentOne(current.project, input.actorId);
  }
}

export class ArchiveProject extends SetProjectArchived {
  protected readonly archived = true;
}

export class UnarchiveProject extends SetProjectArchived {
  protected readonly archived = false;
}
