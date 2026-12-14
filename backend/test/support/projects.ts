import { ObjectId, type Db } from 'mongodb';

import type { ProjectRole } from '#src/modules/projects/domain/Project.js';

/**
 * Ayudantes de `projects` para tests. Sin BE-F6 no hay invitaciones: la pertenencia de un
 * `member` se inserta directamente en `mongod` (nunca por una ruta ni un caso de uso).
 */

export const PROJECTS = {
  collection: '/api/v1/projects',
  project: (id: string) => `/api/v1/projects/${id}`,
  archive: (id: string) => `/api/v1/projects/${id}/archive`,
  unarchive: (id: string) => `/api/v1/projects/${id}/unarchive`,
} as const;

let keySequence = 0;

/** `key` única de 6 letras mayúsculas por proceso de test. */
export const newProjectKey = (): string => {
  keySequence += 1;
  let n = keySequence + Math.floor(Math.random() * 1000) * 10_000;
  let key = '';
  for (let i = 0; i < 6; i += 1) {
    key = String.fromCharCode(65 + (n % 26)) + key;
    n = Math.floor(n / 26);
  }
  return key;
};

export interface InsertProjectOptions {
  ownerId: string;
  members?: readonly { userId: string; role: ProjectRole }[];
  key?: string;
  name?: string;
  description?: string;
  archived?: boolean;
  createdAt?: Date;
}

/** Inserta un proyecto con su `owner` (y miembros opcionales). Devuelve su ID. */
export const insertProject = async (db: Db, options: InsertProjectOptions): Promise<string> => {
  const now = options.createdAt ?? new Date('2026-12-01T00:00:00.000Z');
  const owner = new ObjectId(options.ownerId);
  const result = await db.collection('projects').insertOne({
    key: options.key ?? newProjectKey(),
    name: options.name ?? 'Proyecto de prueba',
    description: options.description ?? '',
    createdBy: owner,
    members: [
      { userId: owner, role: 'owner' },
      ...(options.members ?? []).map((member) => ({ userId: new ObjectId(member.userId), role: member.role })),
    ],
    archived: options.archived ?? false,
    createdAt: now,
    updatedAt: now,
  });
  return result.insertedId.toHexString();
};

/** Añade una pertenencia directamente en `mongod` (sustituye a la invitación de BE-F6 en los tests). */
export const addMember = async (db: Db, projectId: string, userId: string, role: ProjectRole = 'member') => {
  await db.collection('projects').updateOne({ _id: new ObjectId(projectId) }, {
    $push: { members: { userId: new ObjectId(userId), role } },
  } as never);
};
