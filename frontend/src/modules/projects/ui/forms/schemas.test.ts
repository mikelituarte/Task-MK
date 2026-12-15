// Esquemas de los formularios de proyecto, cambios de la edición y página de la URL.
import { describe, expect, it } from 'vitest';

import type { Project } from '../../domain';
import { parsePageParam, withPage } from '../pageParam';
import { projectsTexts } from '../texts';

import { createProjectSchema } from './createProject.schema';
import { editProjectSchema, projectChanges } from './editProject.schema';

const valid = { key: 'WEB', name: 'Web corporativa', description: '' };
const errorsOf = (values: Record<string, string>) => {
  const parsed = createProjectSchema.safeParse(values);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
};

describe('createProjectSchema', () => {
  it.each(['AB', 'ABCDEF', 'WEB'])('acepta la clave %s', (key) => {
    expect(errorsOf({ ...valid, key })).toEqual([]);
  });

  it.each(['A', 'ABCDEFG', 'web', 'WE B', ' WEB', 'W3B', 'AÑO', 'ÁRBOL', ''])('rechaza la clave «%s»', (key) => {
    expect(errorsOf({ ...valid, key })).toEqual([projectsTexts.validation.keyInvalid]);
  });

  it('name de 3 a 100 caracteres tras recortar', () => {
    expect(errorsOf({ ...valid, name: 'abc' })).toEqual([]);
    expect(errorsOf({ ...valid, name: 'a'.repeat(100) })).toEqual([]);
    expect(errorsOf({ ...valid, name: '  ab  ' })).toEqual([projectsTexts.validation.nameTooShort]);
    expect(errorsOf({ ...valid, name: 'a'.repeat(101) })).toEqual([projectsTexts.validation.nameTooLong]);
  });

  it('description hasta 2000 caracteres tras recortar', () => {
    expect(errorsOf({ ...valid, description: 'a'.repeat(2000) })).toEqual([]);
    expect(errorsOf({ ...valid, description: ` ${'a'.repeat(2000)} ` })).toEqual([]);
    expect(errorsOf({ ...valid, description: 'a'.repeat(2001) })).toEqual([
      projectsTexts.validation.descriptionTooLong,
    ]);
  });

  it('recorta name y description', () => {
    expect(createProjectSchema.parse({ ...valid, name: '  Web  ', description: ' Texto ' })).toEqual({
      key: 'WEB',
      name: 'Web',
      description: 'Texto',
    });
  });
});

describe('projectChanges', () => {
  const project: Project = {
    id: '0123456789abcdef01234567',
    key: 'WEB',
    name: 'Web corporativa',
    description: 'Texto',
    createdBy: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    members: [],
    archived: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
  const changes = (name: string, description: string) =>
    projectChanges(editProjectSchema.parse({ name, description }), project);

  it('sin cambios (también tras recortar) devuelve null', () => {
    expect(changes('Web corporativa', 'Texto')).toBeNull();
    expect(changes('  Web corporativa ', ' Texto  ')).toBeNull();
  });

  it('solo incluye los campos que cambian', () => {
    expect(changes('Nuevo', 'Texto')).toEqual({ name: 'Nuevo' });
    expect(changes('Web corporativa', 'Otro')).toEqual({ description: 'Otro' });
    expect(changes('Nuevo', 'Otro')).toEqual({ name: 'Nuevo', description: 'Otro' });
  });

  it('vaciar la descripción envía ""', () => {
    expect(changes('Web corporativa', '   ')).toEqual({ description: '' });
  });

  it('un proyecto sin descripción y el campo vacío no es un cambio', () => {
    const withoutDescription: Project = { ...project };
    delete (withoutDescription as { description?: string }).description;
    expect(
      projectChanges(editProjectSchema.parse({ name: project.name, description: '' }), withoutDescription),
    ).toBeNull();
  });
});

describe('página de la URL', () => {
  it.each([
    [null, 1],
    ['1', 1],
    ['2', 2],
    ['1000', 1000],
    ['1001', 1],
    ['0', 1],
    ['-1', 1],
    ['2.5', 1],
    ['abc', 1],
    ['02', 1],
    ['99999', 1],
  ])('parsePageParam(%s) = %s', (value, page) => {
    expect(parsePageParam(value)).toBe(page);
  });

  it('withPage quita page para la primera página y conserva el resto', () => {
    expect(withPage(new URLSearchParams('page=3&x=1'), 1).toString()).toBe('x=1');
    expect(withPage(new URLSearchParams('x=1'), 4).toString()).toBe('x=1&page=4');
  });
});
