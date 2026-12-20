import { describe, expect, it } from 'vitest';

import { canWrite, findMember, isOwner } from './permissions';
import type { Project } from './Project';

const project: Project = {
  id: '0123456789abcdef01234567',
  key: 'WEB',
  name: 'Web',
  // `createdBy` no da permisos (SEC-018): aquí es un `member`.
  createdBy: 'bbbbbbbbbbbbbbbbbbbbbbbb',
  members: [
    { userId: 'aaaaaaaaaaaaaaaaaaaaaaaa', name: 'Ana', role: 'owner' },
    { userId: 'bbbbbbbbbbbbbbbbbbbbbbbb', name: 'Bruno', role: 'member' },
  ],
  archived: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

describe('permisos de proyecto', () => {
  it('isOwner sale de members[].role, no de createdBy', () => {
    expect(isOwner(project, 'aaaaaaaaaaaaaaaaaaaaaaaa')).toBe(true);
    expect(isOwner(project, 'bbbbbbbbbbbbbbbbbbbbbbbb')).toBe(false);
  });

  it('isOwner es falso para un no miembro y sin usuario', () => {
    expect(isOwner(project, 'cccccccccccccccccccccccc')).toBe(false);
    expect(isOwner(project, undefined)).toBe(false);
  });

  it('findMember devuelve el miembro o undefined', () => {
    expect(findMember(project, 'bbbbbbbbbbbbbbbbbbbbbbbb')?.name).toBe('Bruno');
    expect(findMember(project, undefined)).toBeUndefined();
  });

  it('canWrite es falso en un proyecto archivado', () => {
    expect(canWrite(project)).toBe(true);
    expect(canWrite({ ...project, archived: true })).toBe(false);
  });
});
