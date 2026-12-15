import { ObjectId, type Db } from 'mongodb';

import type { ProjectRole } from '#src/modules/projects/domain/Project.js';

import type { Agent } from './auth.js';

/**
 * Ayudantes de `projects` para tests. `joinProject` une a un usuario por el flujo real (invitar
 * como `owner` y aceptar como invitado); `addMember` e `insertInvitation` escriben directamente
 * en `mongod`, para escenarios que no prueban la entrada al proyecto (BE-F5, matriz).
 */

export const PROJECTS = {
  collection: '/api/v1/projects',
  project: (id: string) => `/api/v1/projects/${id}`,
  archive: (id: string) => `/api/v1/projects/${id}/archive`,
  unarchive: (id: string) => `/api/v1/projects/${id}/unarchive`,
  invitations: (id: string) => `/api/v1/projects/${id}/invitations`,
  invitation: (id: string, invitationId: string) => `/api/v1/projects/${id}/invitations/${invitationId}`,
  myInvitations: '/api/v1/invitations',
  accept: (invitationId: string) => `/api/v1/invitations/${invitationId}/accept`,
  decline: (invitationId: string) => `/api/v1/invitations/${invitationId}/decline`,
  memberMe: (id: string) => `/api/v1/projects/${id}/members/me`,
  member: (id: string, userId: string) => `/api/v1/projects/${id}/members/${userId}`,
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

export interface InsertInvitationOptions {
  projectId: string;
  email: string;
  invitedBy: string;
  role?: ProjectRole;
  status?: 'pending' | 'accepted' | 'declined' | 'cancelled';
  expiresAt?: Date;
}

/** Inserta una invitación directamente en `mongod`. Devuelve su ID. */
export const insertInvitation = async (db: Db, options: InsertInvitationOptions): Promise<string> => {
  const result = await db.collection('project_invitations').insertOne({
    projectId: new ObjectId(options.projectId),
    email: options.email,
    role: options.role ?? 'member',
    invitedBy: new ObjectId(options.invitedBy),
    status: options.status ?? 'pending',
    expiresAt: options.expiresAt ?? new Date('2027-01-01T00:00:00.000Z'),
  });
  return result.insertedId.toHexString();
};

/** Sesión de test: agente con cookies, token CSRF vinculado y usuario. */
export interface ProjectSession {
  agent: Agent;
  csrf: string;
  user: { id: string; email: string };
}

/**
 * Une a `invitee` al proyecto por el flujo real: el `owner` invita (202), el invitado encuentra la
 * invitación en `GET /invitations` y la acepta (200). Devuelve el ID de la invitación.
 */
export const joinProject = async (
  owner: ProjectSession,
  projectId: string,
  invitee: ProjectSession,
  role: ProjectRole = 'member',
): Promise<string> => {
  await owner.agent
    .post(PROJECTS.invitations(projectId))
    .set('X-CSRF-Token', owner.csrf)
    .send({ email: invitee.user.email, role })
    .expect(202);
  const mine = await invitee.agent.get(PROJECTS.myInvitations).query({ pageSize: '100' }).expect(200);
  const invitation = (mine.body as { data: { id: string; projectId: string }[] }).data.find(
    (candidate) => candidate.projectId === projectId,
  );
  if (invitation === undefined) {
    throw new Error('joinProject: el invitado no ve la invitación');
  }
  await invitee.agent.post(PROJECTS.accept(invitation.id)).set('X-CSRF-Token', invitee.csrf).expect(200);
  return invitation.id;
};
