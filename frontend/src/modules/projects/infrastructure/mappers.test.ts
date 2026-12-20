// Esquemas de respuesta y mappers (plan-frontend F5, tarea 2; D-08).
import { describe, expect, it } from 'vitest';

import {
  invitationAcceptedDto,
  myInvitationDto,
  myInvitationPageDto,
  projectDto,
  projectInvitationDto,
  projectInvitationPageDto,
  projectPageDto,
} from './dto';
import { toMyInvitation, toProject, toProjectInvitation } from './mappers';
import { MEMBER, OWNER, makeProject, serialize } from './__mocks__/projectsServer';

const asOwner = serialize(makeProject(), OWNER);
const asMember = serialize(makeProject(), MEMBER);

describe('projectDto y toProject', () => {
  it('acepta la respuesta del contrato y la convierte al dominio', () => {
    const project = toProject(projectDto.parse(asOwner));
    expect(project).toMatchObject({ id: asOwner.id, key: 'WEB', name: 'Web corporativa', archived: false });
    expect(project.members[0]).toEqual({ userId: OWNER.id, name: OWNER.name, role: 'owner', email: OWNER.email });
  });

  it('sin email en la respuesta (member), el miembro no tiene la clave email', () => {
    const project = toProject(projectDto.parse(asMember));
    for (const member of project.members) {
      expect(member).not.toHaveProperty('email');
    }
  });

  it('normaliza description vacía, ausente o null a undefined', () => {
    for (const description of ['', null, undefined]) {
      const project = toProject(projectDto.parse({ ...asOwner, description }));
      expect(project).not.toHaveProperty('description');
    }
  });

  it('email null se trata como ausente', () => {
    const members = asOwner.members.map((member) => ({ ...member, email: null }));
    const project = toProject(projectDto.parse({ ...asOwner, members }));
    expect(project.members[0]).not.toHaveProperty('email');
  });

  it('tolera campos adicionales (cambios aditivos, sin .strict())', () => {
    const parsed = projectDto.safeParse({ ...asOwner, color: 'azul' });
    expect(parsed.success).toBe(true);
    expect(toProject(projectDto.parse({ ...asOwner, color: 'azul' }))).not.toHaveProperty('color');
  });

  it.each([
    ['id mal formado', { id: 'p1' }],
    ['rol desconocido', { members: [{ userId: OWNER.id, name: 'Ana', role: 'admin' }] }],
    ['archived no booleano', { archived: 'no' }],
    ['fecha no ISO', { createdAt: 'ayer' }],
    ['sin members', { members: undefined }],
  ])('rechaza %s', (_case, patch) => {
    expect(projectDto.safeParse({ ...asOwner, ...patch }).success).toBe(false);
  });

  it('projectPageDto exige data y meta', () => {
    expect(projectPageDto.safeParse({ data: [asOwner], meta: { page: 1, pageSize: 20, total: 1 } }).success).toBe(true);
    expect(projectPageDto.safeParse({ data: [asOwner] }).success).toBe(false);
    expect(projectPageDto.safeParse({ data: [asOwner], meta: { page: 0, pageSize: 20, total: 1 } }).success).toBe(
      false,
    );
  });
});

describe('invitaciones: DTO y mappers (F6)', () => {
  const projectInvitation = {
    id: '1111111111111111111111aa',
    projectId: '0123456789abcdef01234567',
    email: 'dani@example.com',
    role: 'member',
    status: 'pending',
    invitedBy: OWNER.id,
    expiresAt: '2026-12-29T12:00:00.000Z',
  };
  const myInvitation = {
    id: '1111111111111111111111aa',
    projectId: '0123456789abcdef01234567',
    projectName: 'Web corporativa',
    role: 'owner',
    invitedByName: 'Ana Pérez',
    expiresAt: '2026-12-29T12:00:00.000Z',
  };

  it('toProjectInvitation copia los campos del dominio y descarta los adicionales', () => {
    const invitation = toProjectInvitation(projectInvitationDto.parse({ ...projectInvitation, extra: 1 }));
    expect(invitation).toEqual({
      id: projectInvitation.id,
      projectId: projectInvitation.projectId,
      email: 'dani@example.com',
      role: 'member',
      invitedBy: OWNER.id,
      expiresAt: projectInvitation.expiresAt,
    });
  });

  it('toMyInvitation no tiene emails y descarta campos adicionales', () => {
    const invitation = toMyInvitation(myInvitationDto.parse({ ...myInvitation, invitedByEmail: 'x@example.com' }));
    expect(invitation).toEqual(myInvitation);
    expect(JSON.stringify(invitation)).not.toContain('@');
  });

  it.each([
    ['rol desconocido', { role: 'admin' }],
    ['id mal formado', { id: 'i1' }],
    ['caducidad no ISO', { expiresAt: 'mañana' }],
  ])('projectInvitationDto y myInvitationDto rechazan %s', (_case, patch) => {
    expect(projectInvitationDto.safeParse({ ...projectInvitation, ...patch }).success).toBe(false);
    expect(myInvitationDto.safeParse({ ...myInvitation, ...patch }).success).toBe(false);
  });

  it('las páginas exigen data y meta', () => {
    const meta = { page: 1, pageSize: 100, total: 1 };
    expect(projectInvitationPageDto.safeParse({ data: [projectInvitation], meta }).success).toBe(true);
    expect(myInvitationPageDto.safeParse({ data: [myInvitation], meta }).success).toBe(true);
    expect(myInvitationPageDto.safeParse({ data: [myInvitation] }).success).toBe(false);
  });

  it('el 202 de invitar solo admite { status: "accepted" }', () => {
    expect(invitationAcceptedDto.safeParse({ status: 'accepted' }).success).toBe(true);
    expect(invitationAcceptedDto.safeParse({ status: 'created' }).success).toBe(false);
    expect(invitationAcceptedDto.safeParse({}).success).toBe(false);
  });
});
