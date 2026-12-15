// Esquemas de respuesta y mappers (plan-frontend F5, tarea 2; D-08).
import { describe, expect, it } from 'vitest';

import { projectDto, projectPageDto } from './dto';
import { toProject } from './mappers';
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
