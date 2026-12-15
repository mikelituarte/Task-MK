import type { Id, PageRequest } from '#src/shared/domain/types.js';

import { ProjectKeyTakenError } from '#src/modules/projects/domain/errors.js';
import type { JoinResult, ProjectRepository } from '#src/modules/projects/domain/ports.js';
import type { NewProject, Project, ProjectDetailsChange, ProjectRole } from '#src/modules/projects/domain/Project.js';

const copy = (project: Project): Project => ({ ...project, members: project.members.map((member) => ({ ...member })) });

const isMember = (project: Project, userId: Id): boolean => project.members.some((member) => member.userId === userId);

const isOwner = (project: Project, userId: Id): boolean =>
  project.members.some((member) => member.userId === userId && member.role === 'owner');

/** Fake de `ProjectRepository` para tests unitarios (plan-backend §7). */
export class InMemoryProjectRepository implements ProjectRepository {
  readonly projects = new Map<Id, Project>();
  private sequence = 0;

  add(project: Project): Project {
    this.projects.set(project.id, copy(project));
    return project;
  }

  nextId(): Id {
    this.sequence += 1;
    return this.sequence.toString(16).padStart(24, '0');
  }

  findForMember(projectId: Id, userId: Id): Promise<Project | null> {
    const project = this.projects.get(projectId);
    return Promise.resolve(project !== undefined && isMember(project, userId) ? copy(project) : null);
  }

  listForMember(userId: Id, page: PageRequest): Promise<{ items: Project[]; total: number }> {
    const all = [...this.projects.values()]
      .filter((project) => isMember(project, userId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    const start = (page.page - 1) * page.pageSize;
    return Promise.resolve({ items: all.slice(start, start + page.pageSize).map(copy), total: all.length });
  }

  countForMember(userId: Id): Promise<number> {
    return Promise.resolve([...this.projects.values()].filter((project) => isMember(project, userId)).length);
  }

  insert(project: NewProject): Promise<Project> {
    if ([...this.projects.values()].some((candidate) => candidate.key === project.key)) {
      return Promise.reject(new ProjectKeyTakenError());
    }
    const created: Project = {
      id: this.nextId(),
      key: project.key,
      name: project.name,
      description: project.description,
      createdBy: project.createdBy,
      members: [{ userId: project.createdBy, role: 'owner' }],
      archived: false,
      createdAt: project.now,
      updatedAt: project.now,
    };
    this.projects.set(created.id, created);
    return Promise.resolve(copy(created));
  }

  deleteCreated(projectId: Id, createdBy: Id): Promise<void> {
    if (this.projects.get(projectId)?.createdBy === createdBy) {
      this.projects.delete(projectId);
    }
    return Promise.resolve();
  }

  updateDetails(projectId: Id, ownerId: Id, change: ProjectDetailsChange, now: Date): Promise<Project | null> {
    const project = this.projects.get(projectId);
    if (project === undefined || project.archived || !isOwner(project, ownerId)) {
      return Promise.resolve(null);
    }
    const updated: Project = {
      ...project,
      ...(change.name === undefined ? {} : { name: change.name }),
      ...(change.description === undefined ? {} : { description: change.description }),
      updatedAt: now,
    };
    this.projects.set(projectId, updated);
    return Promise.resolve(copy(updated));
  }

  setArchived(projectId: Id, ownerId: Id, archived: boolean, now: Date): Promise<Project | null> {
    const project = this.projects.get(projectId);
    if (project === undefined || project.archived === archived || !isOwner(project, ownerId)) {
      return Promise.resolve(null);
    }
    const updated: Project = { ...project, archived, updatedAt: now };
    this.projects.set(projectId, updated);
    return Promise.resolve(copy(updated));
  }

  joinFromInvitation(projectId: Id, userId: Id, role: ProjectRole, quota: number, now: Date): Promise<JoinResult> {
    const project = this.projects.get(projectId);
    if (project === undefined) {
      return Promise.resolve({ outcome: 'not-found' });
    }
    if (isMember(project, userId)) {
      return Promise.resolve({ outcome: 'already-member', project: copy(project) });
    }
    if (project.archived) {
      return Promise.resolve({ outcome: 'archived' });
    }
    if (project.members.length >= quota) {
      return Promise.resolve({ outcome: 'quota' });
    }
    const updated: Project = { ...project, members: [...project.members, { userId, role }], updatedAt: now };
    this.projects.set(projectId, updated);
    return Promise.resolve({ outcome: 'joined', project: copy(updated) });
  }

  changeMemberRole(projectId: Id, ownerId: Id, targetId: Id, role: ProjectRole, now: Date): Promise<Project | null> {
    const project = this.projects.get(projectId);
    const target = project?.members.find((member) => member.userId === targetId);
    if (project === undefined || project.archived || !isOwner(project, ownerId) || target === undefined) {
      return Promise.resolve(null);
    }
    if (target.role === role || (role === 'member' && ownerCount(project) <= 1)) {
      return Promise.resolve(null);
    }
    const updated: Project = {
      ...project,
      members: project.members.map((member) => (member.userId === targetId ? { ...member, role } : member)),
      updatedAt: now,
    };
    this.projects.set(projectId, updated);
    return Promise.resolve(copy(updated));
  }

  removeMember(projectId: Id, actorId: Id, targetId: Id, now: Date): Promise<boolean> {
    const project = this.projects.get(projectId);
    const target = project?.members.find((member) => member.userId === targetId);
    if (project === undefined || target === undefined) {
      return Promise.resolve(false);
    }
    const actorAllowed = actorId === targetId || isOwner(project, actorId);
    if (!actorAllowed || (target.role === 'owner' && ownerCount(project) <= 1)) {
      return Promise.resolve(false);
    }
    this.projects.set(projectId, {
      ...project,
      members: project.members.filter((member) => member.userId !== targetId),
      updatedAt: now,
    });
    return Promise.resolve(true);
  }
}

const ownerCount = (project: Project): number => project.members.filter((member) => member.role === 'owner').length;
