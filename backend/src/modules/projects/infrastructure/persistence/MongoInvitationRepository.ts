import type { Collection, Db, Filter, ObjectId } from 'mongodb';

import type { Id, PageRequest } from '#src/shared/domain/types.js';
import { isDuplicateKeyError, toObjectId } from '#src/shared/infrastructure/database/objectId.js';

import type { InvitationRepository } from '#src/modules/projects/domain/ports.js';
import type {
  InvitationStatus,
  InviteeInvitation,
  PendingInvitationRequest,
  ProjectInvitation,
} from '#src/modules/projects/domain/ProjectInvitation.js';
import type { ProjectRole } from '#src/modules/projects/domain/Project.js';

/** Documento de `project_invitations` (plan-backend §4.2). */
export interface InvitationDocument {
  _id: ObjectId;
  projectId: ObjectId;
  email: string;
  role: ProjectRole;
  invitedBy: ObjectId;
  status: InvitationStatus;
  expiresAt: Date;
}

/** Campo a campo: ignora los campos desconocidos (expand/contract, §4.1). */
export const toInvitation = (doc: InvitationDocument): ProjectInvitation => ({
  id: doc._id.toHexString(),
  projectId: doc.projectId.toHexString(),
  email: doc.email,
  role: doc.role,
  invitedBy: doc.invitedBy.toHexString(),
  status: doc.status,
  expiresAt: doc.expiresAt,
});

/** Orden total y estable de los listados (decisión de BE-F6): la más reciente o renovada primero. */
export const INVITATION_SORT = { expiresAt: -1, _id: -1 } as const;

/** Vigente: `pending` y sin caducar, también en el filtro (el TTL borra con retraso, §4.1). */
const open = (now: Date): Filter<InvitationDocument> => ({ status: 'pending', expiresAt: { $gt: now } });

const skip = (page: PageRequest): number => (page.page - 1) * page.pageSize;

export class MongoInvitationRepository implements InvitationRepository {
  private readonly invitations: Collection<InvitationDocument>;
  private readonly projects: Collection<{ _id: ObjectId; name: string }>;

  constructor(db: Db) {
    this.invitations = db.collection<InvitationDocument>('project_invitations');
    this.projects = db.collection('projects');
  }

  async upsertPending(request: PendingInvitationRequest): Promise<{ invitation: ProjectInvitation; created: boolean }> {
    const projectId = toObjectId(request.projectId);
    const invitedBy = toObjectId(request.invitedBy);
    if (projectId === null || invitedBy === null) {
      throw new Error('MongoInvitationRepository: IDs no válidos');
    }
    const attempt = () =>
      this.invitations.findOneAndUpdate(
        // Índice único parcial `project_invitations_project_email_pending_unique`. El email es
        // solo un valor de igualdad, ya normalizado.
        { projectId, email: request.email, status: 'pending' },
        {
          $set: { role: request.role, invitedBy, expiresAt: request.expiresAt },
          $setOnInsert: { projectId, email: request.email, status: 'pending' },
        },
        { upsert: true, returnDocument: 'after', includeResultMetadata: true },
      );
    let result;
    try {
      result = await attempt();
    } catch (error) {
      // Dos `upsert` simultáneos: uno inserta y el otro choca con el índice. Al repetir,
      // el segundo encuentra la invitación y la renueva.
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
      result = await attempt();
    }
    if (result.value === null) {
      throw new Error('MongoInvitationRepository: upsert sin documento');
    }
    return { invitation: toInvitation(result.value), created: result.lastErrorObject?.updatedExisting !== true };
  }

  async listOpenForProject(
    projectId: Id,
    now: Date,
    page: PageRequest,
  ): Promise<{ items: ProjectInvitation[]; total: number }> {
    const _id = toObjectId(projectId);
    if (_id === null) {
      return { items: [], total: 0 };
    }
    const filter: Filter<InvitationDocument> = { projectId: _id, ...open(now) };
    const [docs, total] = await Promise.all([
      this.invitations.find(filter).sort(INVITATION_SORT).skip(skip(page)).limit(page.pageSize).toArray(),
      this.invitations.countDocuments(filter),
    ]);
    return { items: docs.map(toInvitation), total };
  }

  async cancelOpen(invitationId: Id, projectId: Id, now: Date): Promise<ProjectInvitation | null> {
    const _id = toObjectId(invitationId);
    const project = toObjectId(projectId);
    if (_id === null || project === null) {
      return null;
    }
    // `_id` de la invitación y `projectId` del proyecto cargado por el guard, en el mismo filtro.
    const doc = await this.invitations.findOneAndUpdate(
      { _id, projectId: project, ...open(now) },
      { $set: { status: 'cancelled' } },
      { returnDocument: 'after' },
    );
    return doc === null ? null : toInvitation(doc);
  }

  async listOpenForInvitee(
    email: string,
    now: Date,
    page: PageRequest,
  ): Promise<{ items: InviteeInvitation[]; total: number }> {
    const filter: Filter<InvitationDocument> = { email, ...open(now) };
    const [docs, total] = await Promise.all([
      this.invitations.find(filter).sort(INVITATION_SORT).skip(skip(page)).limit(page.pageSize).toArray(),
      this.invitations.countDocuments(filter),
    ]);
    // Una consulta a `projects`, acotada a los `projectId` de las invitaciones del propio actor.
    const projectIds = [...new Map(docs.map((doc) => [doc.projectId.toHexString(), doc.projectId])).values()];
    const names = new Map<string, string>();
    if (projectIds.length > 0) {
      const projects = await this.projects.find({ _id: { $in: projectIds } }, { projection: { name: 1 } }).toArray();
      for (const project of projects) {
        names.set(project._id.toHexString(), project.name);
      }
    }
    return {
      // Un proyecto que ya no existe no deja aceptar nada: su invitación no se lista.
      items: docs.flatMap((doc) => {
        const projectName = names.get(doc.projectId.toHexString());
        return projectName === undefined ? [] : [{ ...toInvitation(doc), projectName }];
      }),
      total,
    };
  }

  async findOpenForInvitee(invitationId: Id, email: string, now: Date): Promise<ProjectInvitation | null> {
    const _id = toObjectId(invitationId);
    if (_id === null) {
      return null;
    }
    const doc = await this.invitations.findOne({ _id, email, ...open(now) });
    return doc === null ? null : toInvitation(doc);
  }

  async respond(
    invitationId: Id,
    email: string,
    status: Extract<InvitationStatus, 'accepted' | 'declined'>,
    now: Date,
  ): Promise<ProjectInvitation | null> {
    const _id = toObjectId(invitationId);
    if (_id === null) {
      return null;
    }
    const doc = await this.invitations.findOneAndUpdate(
      { _id, email, ...open(now) },
      { $set: { status } },
      { returnDocument: 'after' },
    );
    return doc === null ? null : toInvitation(doc);
  }
}
