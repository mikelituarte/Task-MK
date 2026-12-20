import type { Id } from '#src/shared/domain/types.js';

import type { ProjectMembership, ProjectMembershipChecker, TaskProjectRole } from '#src/modules/tasks/domain/ports.js';

interface FakeProject {
  key: string;
  archived: boolean;
  members: Map<Id, TaskProjectRole>;
}

/** Fake de `ProjectMembershipChecker` para tests unitarios (plan-backend §7). */
export class InMemoryProjectMembershipChecker implements ProjectMembershipChecker {
  readonly projects = new Map<Id, FakeProject>();

  addProject(projectId: Id, key: string, members: Record<Id, TaskProjectRole>, archived = false): void {
    this.projects.set(projectId, { key, archived, members: new Map(Object.entries(members)) });
  }

  setArchived(projectId: Id, archived: boolean): void {
    const project = this.projects.get(projectId);
    if (project !== undefined) {
      project.archived = archived;
    }
  }

  removeMember(projectId: Id, userId: Id): void {
    this.projects.get(projectId)?.members.delete(userId);
  }

  membershipOf(projectId: Id, userId: Id): Promise<ProjectMembership | null> {
    const project = this.projects.get(projectId);
    const role = project?.members.get(userId);
    return Promise.resolve(
      project === undefined || role === undefined
        ? null
        : { projectId, role, archived: project.archived, key: project.key },
    );
  }

  isMember(projectId: Id, userId: Id): Promise<boolean> {
    return Promise.resolve(this.projects.get(projectId)?.members.has(userId) ?? false);
  }
}
