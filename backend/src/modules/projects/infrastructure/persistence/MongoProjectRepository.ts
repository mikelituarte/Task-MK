import { ObjectId, type Collection, type Db, type Filter } from 'mongodb';

import type { Id, PageRequest } from '#src/shared/domain/types.js';
import { isDuplicateKeyError, toObjectId } from '#src/shared/infrastructure/database/objectId.js';

import { ProjectKeyTakenError } from '#src/modules/projects/domain/errors.js';
import type { ProjectRepository } from '#src/modules/projects/domain/ports.js';
import type { NewProject, Project, ProjectDetailsChange, ProjectRole } from '#src/modules/projects/domain/Project.js';

/** Documento de `projects` (plan-backend §4.2). */
export interface ProjectDocument {
  _id: ObjectId;
  key: string;
  name: string;
  description: string;
  createdBy: ObjectId;
  members: { userId: ObjectId; role: ProjectRole }[];
  archived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Campo a campo: ignora los campos desconocidos (expand/contract, §4.1). */
export const toProject = (doc: ProjectDocument): Project => ({
  id: doc._id.toHexString(),
  key: doc.key,
  name: doc.name,
  description: doc.description ?? '',
  createdBy: doc.createdBy.toHexString(),
  members: (doc.members ?? []).map((member) => ({ userId: member.userId.toHexString(), role: member.role })),
  archived: doc.archived === true,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

/** Orden total y estable del listado (decisión de BE-F5): `-createdAt` con `-_id` de desempate. */
export const LIST_SORT = { createdAt: -1, _id: -1 } as const;

export class MongoProjectRepository implements ProjectRepository {
  private readonly projects: Collection<ProjectDocument>;

  constructor(db: Db) {
    this.projects = db.collection<ProjectDocument>('projects');
  }

  /** Filtro de la barrera (§3.6): `_id` y `members.userId` en la misma consulta. */
  static memberFilter(projectId: ObjectId, userId: ObjectId): Filter<ProjectDocument> {
    return { _id: projectId, 'members.userId': userId };
  }

  /** Filtro de escritura: además, el actor debe ser `owner`. */
  private static ownerFilter(projectId: ObjectId, ownerId: ObjectId): Filter<ProjectDocument> {
    return { _id: projectId, members: { $elemMatch: { userId: ownerId, role: 'owner' } } };
  }

  async findForMember(projectId: Id, userId: Id): Promise<Project | null> {
    const _id = toObjectId(projectId);
    const user = toObjectId(userId);
    if (_id === null || user === null) {
      return null;
    }
    const doc = await this.projects.findOne(MongoProjectRepository.memberFilter(_id, user));
    return doc === null ? null : toProject(doc);
  }

  async listForMember(userId: Id, page: PageRequest): Promise<{ items: Project[]; total: number }> {
    const user = toObjectId(userId);
    if (user === null) {
      return { items: [], total: 0 };
    }
    const filter: Filter<ProjectDocument> = { 'members.userId': user };
    const [docs, total] = await Promise.all([
      this.projects
        .find(filter)
        .sort(LIST_SORT)
        .skip((page.page - 1) * page.pageSize)
        .limit(page.pageSize)
        .toArray(),
      this.projects.countDocuments(filter),
    ]);
    return { items: docs.map(toProject), total };
  }

  async countForMember(userId: Id): Promise<number> {
    const user = toObjectId(userId);
    return user === null ? 0 : this.projects.countDocuments({ 'members.userId': user });
  }

  async insert(project: NewProject): Promise<Project> {
    const createdBy = toObjectId(project.createdBy);
    if (createdBy === null) {
      throw new Error('MongoProjectRepository: createdBy no es un ObjectId');
    }
    const doc: ProjectDocument = {
      _id: new ObjectId(),
      key: project.key,
      name: project.name,
      description: project.description,
      createdBy,
      members: [{ userId: createdBy, role: 'owner' }],
      archived: false,
      createdAt: project.now,
      updatedAt: project.now,
    };
    try {
      await this.projects.insertOne(doc);
    } catch (error) {
      // Índice único `projects_key_unique` (409), sin comprobar antes si existe.
      if (isDuplicateKeyError(error)) {
        throw new ProjectKeyTakenError();
      }
      throw error;
    }
    return toProject(doc);
  }

  async deleteCreated(projectId: Id, createdBy: Id): Promise<void> {
    const _id = toObjectId(projectId);
    const creator = toObjectId(createdBy);
    if (_id !== null && creator !== null) {
      await this.projects.deleteOne({ _id, createdBy: creator });
    }
  }

  async updateDetails(projectId: Id, ownerId: Id, change: ProjectDetailsChange, now: Date): Promise<Project | null> {
    const _id = toObjectId(projectId);
    const owner = toObjectId(ownerId);
    if (_id === null || owner === null) {
      return null;
    }
    // `$set` desde el caso de uso, campo a campo; nunca desde el body (§4.1).
    const set: Partial<ProjectDocument> = { updatedAt: now };
    if (change.name !== undefined) {
      set.name = change.name;
    }
    if (change.description !== undefined) {
      set.description = change.description;
    }
    const doc = await this.projects.findOneAndUpdate(
      { ...MongoProjectRepository.ownerFilter(_id, owner), archived: false },
      { $set: set },
      { returnDocument: 'after' },
    );
    return doc === null ? null : toProject(doc);
  }

  async setArchived(projectId: Id, ownerId: Id, archived: boolean, now: Date): Promise<Project | null> {
    const _id = toObjectId(projectId);
    const owner = toObjectId(ownerId);
    if (_id === null || owner === null) {
      return null;
    }
    const doc = await this.projects.findOneAndUpdate(
      { ...MongoProjectRepository.ownerFilter(_id, owner), archived: !archived },
      { $set: { archived, updatedAt: now } },
      { returnDocument: 'after' },
    );
    return doc === null ? null : toProject(doc);
  }
}
