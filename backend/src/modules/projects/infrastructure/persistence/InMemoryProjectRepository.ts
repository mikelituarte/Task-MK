import type { Id, PageRequest } from '#src/shared/domain/types.js';

import { ProjectKeyTakenError } from '#src/modules/projects/domain/errors.js';
import type { ProjectRepository } from '#src/modules/projects/domain/ports.js';
import type { NewProject, Project, ProjectDetailsChange } from '#src/modules/projects/domain/Project.js';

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
}
