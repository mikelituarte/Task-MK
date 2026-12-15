import type { Id, PageRequest } from '#src/shared/domain/types.js';

import type { InvitationRepository } from '#src/modules/projects/domain/ports.js';
import {
  isOpen,
  type InvitationStatus,
  type InviteeInvitation,
  type PendingInvitationRequest,
  type ProjectInvitation,
} from '#src/modules/projects/domain/ProjectInvitation.js';

import type { InMemoryProjectRepository } from '#src/modules/projects/infrastructure/persistence/InMemoryProjectRepository.js';

const byNewest = (a: ProjectInvitation, b: ProjectInvitation): number =>
  b.expiresAt.getTime() - a.expiresAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

const pageOf = <T>(items: T[], page: PageRequest): T[] =>
  items.slice((page.page - 1) * page.pageSize, page.page * page.pageSize);

/** Fake de `InvitationRepository` para tests unitarios (plan-backend §7). */
export class InMemoryInvitationRepository implements InvitationRepository {
  readonly invitations = new Map<Id, ProjectInvitation>();
  private sequence = 0;

  constructor(private readonly projects: InMemoryProjectRepository) {}

  upsertPending(request: PendingInvitationRequest): Promise<{ invitation: ProjectInvitation; created: boolean }> {
    const existing = [...this.invitations.values()].find(
      (candidate) =>
        candidate.projectId === request.projectId &&
        candidate.email === request.email &&
        candidate.status === 'pending',
    );
    if (existing !== undefined) {
      const renewed = { ...existing, role: request.role, invitedBy: request.invitedBy, expiresAt: request.expiresAt };
      this.invitations.set(existing.id, renewed);
      return Promise.resolve({ invitation: { ...renewed }, created: false });
    }
    this.sequence += 1;
    const created: ProjectInvitation = {
      id: `f${this.sequence.toString(16).padStart(23, '0')}`,
      projectId: request.projectId,
      email: request.email,
      role: request.role,
      invitedBy: request.invitedBy,
      status: 'pending',
      expiresAt: request.expiresAt,
    };
    this.invitations.set(created.id, created);
    return Promise.resolve({ invitation: { ...created }, created: true });
  }

  listOpenForProject(
    projectId: Id,
    now: Date,
    page: PageRequest,
  ): Promise<{ items: ProjectInvitation[]; total: number }> {
    const all = [...this.invitations.values()]
      .filter((invitation) => invitation.projectId === projectId && isOpen(invitation, now))
      .sort(byNewest);
    return Promise.resolve({ items: pageOf(all, page).map((item) => ({ ...item })), total: all.length });
  }

  cancelOpen(invitationId: Id, projectId: Id, now: Date): Promise<ProjectInvitation | null> {
    const invitation = this.invitations.get(invitationId);
    if (invitation === undefined || invitation.projectId !== projectId || !isOpen(invitation, now)) {
      return Promise.resolve(null);
    }
    return Promise.resolve(this.setStatus(invitation, 'cancelled'));
  }

  listOpenForInvitee(
    email: string,
    now: Date,
    page: PageRequest,
  ): Promise<{ items: InviteeInvitation[]; total: number }> {
    const all = [...this.invitations.values()]
      .filter((invitation) => invitation.email === email && isOpen(invitation, now))
      .sort(byNewest);
    return Promise.resolve({
      items: pageOf(all, page).flatMap((invitation) => {
        const project = this.projects.projects.get(invitation.projectId);
        return project === undefined ? [] : [{ ...invitation, projectName: project.name }];
      }),
      total: all.length,
    });
  }

  findOpenForInvitee(invitationId: Id, email: string, now: Date): Promise<ProjectInvitation | null> {
    const invitation = this.invitations.get(invitationId);
    return Promise.resolve(
      invitation !== undefined && invitation.email === email && isOpen(invitation, now) ? { ...invitation } : null,
    );
  }

  respond(
    invitationId: Id,
    email: string,
    status: Extract<InvitationStatus, 'accepted' | 'declined'>,
    now: Date,
  ): Promise<ProjectInvitation | null> {
    const invitation = this.invitations.get(invitationId);
    if (invitation === undefined || invitation.email !== email || !isOpen(invitation, now)) {
      return Promise.resolve(null);
    }
    return Promise.resolve(this.setStatus(invitation, status));
  }

  private setStatus(invitation: ProjectInvitation, status: InvitationStatus): ProjectInvitation {
    const updated = { ...invitation, status };
    this.invitations.set(invitation.id, updated);
    return { ...updated };
  }
}
