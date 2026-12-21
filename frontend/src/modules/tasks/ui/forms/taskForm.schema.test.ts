// Reglas del formulario de tarea (openapi.yaml): las mismas que el backend, tras recortar.
import { describe, expect, it } from 'vitest';

import { taskDto } from '../../infrastructure/dto';
import { toTask } from '../../infrastructure/mappers';
import { makeTask } from '../../infrastructure/__mocks__/tasksServer';
import { UNASSIGNED } from '../components/options';

import { emptyTaskForm, taskFormSchema, taskToForm, toCreateInput, toTaskValues } from './taskForm.schema';

const valid = { ...emptyTaskForm(), title: 'Tarea válida' };
const parse = (overrides: Partial<typeof valid>) => taskFormSchema.safeParse({ ...valid, ...overrides });

describe('taskFormSchema', () => {
  it.each([
    ['título de 3 tras recortar', { title: '  abc  ' }, true],
    ['título de 2 tras recortar', { title: '  ab  ' }, false],
    ['título de solo espacios', { title: '     ' }, false],
    ['título de 200', { title: 'a'.repeat(200) }, true],
    ['título de 201', { title: 'a'.repeat(201) }, false],
    ['descripción de 10 000 con espacios alrededor', { description: ` ${'a'.repeat(10_000)} ` }, true],
    ['descripción de 10 001', { description: 'a'.repeat(10_001) }, false],
    ['fecha vacía', { dueDate: '' }, true],
    ['fecha inexistente', { dueDate: '2027-02-30' }, false],
    ['fecha anterior a 2000', { dueDate: '1999-12-31' }, false],
    ['estimación 0', { estimate: '0' }, true],
    ['estimación 1 000 000', { estimate: '1000000' }, true],
    ['estimación 1 000 001', { estimate: '1000001' }, false],
    ['estimación decimal', { estimate: '1.5' }, false],
    ['estimación negativa', { estimate: '-1' }, false],
    ['estimación con exponente', { estimate: '1e3' }, false],
  ])('%s → válido: %s', (_name, overrides, ok) => {
    expect(parse(overrides).success).toBe(ok);
  });
});

describe('conversión', () => {
  it('normaliza vacíos y convierte la fecha a medianoche UTC', () => {
    const output = taskFormSchema.parse({ ...valid, title: '  Hola  ', dueDate: '2027-03-01', estimate: ' 7 ' });
    expect(toTaskValues(output)).toEqual({
      title: 'Hola',
      description: '',
      priority: 'medium',
      type: 'feature',
      assigneeId: null,
      dueDate: '2027-03-01T00:00:00.000Z',
      estimate: 7,
    });
  });

  it('el alta omite los vacíos', () => {
    const values = toTaskValues(taskFormSchema.parse(valid));
    expect(toCreateInput(values)).toEqual({ title: 'Tarea válida', type: 'feature', priority: 'medium' });
  });

  it('una tarea sin asignar ni fecha vuelve al formulario con «sin asignar» y campos vacíos', () => {
    const task = toTask(
      taskDto.parse({ ...makeTask(), description: '', assigneeId: null, dueDate: null, estimate: null }),
    );
    const form = taskToForm(task);
    expect(form).toMatchObject({ description: '', assigneeId: UNASSIGNED, dueDate: '', estimate: '' });
  });
});
