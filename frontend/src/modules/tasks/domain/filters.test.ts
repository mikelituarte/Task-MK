// Filtros de la URL (plan-frontend F7, tarea 4; D-02, REQ-Z08): un valor inválido se descarta al leerlo.
import { describe, expect, it } from 'vitest';

import {
  boardFiltersOf,
  DEFAULT_TASK_FILTERS,
  parseTaskFilters,
  taskFiltersToEntries,
  withFilterChange,
  type TaskFilters,
} from './filters';

const ASSIGNEE = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const parse = (search: string) => parseTaskFilters(new URLSearchParams(search));

describe('parseTaskFilters', () => {
  it('sin parámetros da los valores por defecto', () => {
    expect(parse('')).toEqual(DEFAULT_TASK_FILTERS);
  });

  it('lee todos los filtros válidos', () => {
    expect(
      parse(
        `status=in_review&priority=high&type=bug&assigneeId=${ASSIGNEE}&q=%20login%20&sort=-dueDate&page=3&pageSize=50`,
      ),
    ).toEqual({
      status: 'in_review',
      priority: 'high',
      type: 'bug',
      assigneeId: ASSIGNEE,
      q: 'login',
      sort: '-dueDate',
      page: 3,
      pageSize: 50,
    });
  });

  it.each([
    ['estado desconocido', 'status=archived', {}],
    ['prioridad desconocida', 'priority=urgent', {}],
    ['tipo desconocido', 'type=epic', {}],
    ['filtro repetido', 'status=todo&status=done', {}],
    ['assigneeId mal formado', 'assigneeId=BBBBBBBBBBBBBBBBBBBBBBBB', {}],
    ['assigneeId corto', 'assigneeId=bbbb', {}],
    ['sort fuera de la lista', 'sort=title', {}],
    ['sort con operador', 'sort=%24natural', {}],
    ['page=0', 'page=0', {}],
    ['page=1001', 'page=1001', {}],
    ['page no numérica', 'page=2e1', {}],
    ['page repetida', 'page=2&page=3', {}],
    ['pageSize=101', 'pageSize=101', {}],
    ['pageSize=0', 'pageSize=0', {}],
    ['q de 101 caracteres', `q=${'a'.repeat(101)}`, {}],
    ['q vacío', 'q=', {}],
    ['q de solo espacios', 'q=%20%20%20', {}],
    ['clave con operador', 'status%5B%24ne%5D=todo', {}],
  ])('descarta %s', (_name, search, expected) => {
    expect(parse(search)).toEqual({ ...DEFAULT_TASK_FILTERS, ...expected });
  });

  it('acepta los límites: page=1000, pageSize=100 y q de 100 caracteres', () => {
    const q = 'a'.repeat(100);
    expect(parse(`page=1000&pageSize=100&q=${q}`)).toEqual({ ...DEFAULT_TASK_FILTERS, page: 1000, pageSize: 100, q });
  });
});

describe('taskFiltersToEntries', () => {
  it('omite los valores por defecto', () => {
    expect(taskFiltersToEntries(DEFAULT_TASK_FILTERS)).toEqual([]);
  });

  it('ida y vuelta: la URL reproduce los filtros', () => {
    const filters: TaskFilters = {
      status: 'done',
      priority: 'low',
      type: 'chore',
      assigneeId: ASSIGNEE,
      q: 'texto',
      sort: 'priority',
      page: 4,
      pageSize: 10,
    };
    expect(parseTaskFilters(new URLSearchParams(taskFiltersToEntries(filters)))).toEqual(filters);
  });
});

describe('withFilterChange', () => {
  it('vuelve a la página 1 y quita los filtros que pasan a undefined', () => {
    const current: TaskFilters = { ...DEFAULT_TASK_FILTERS, status: 'todo', page: 5 };
    expect(withFilterChange(current, { status: undefined, priority: 'high' })).toEqual({
      ...DEFAULT_TASK_FILTERS,
      priority: 'high',
    });
  });
});

describe('boardFiltersOf', () => {
  it('quita estado, página y tamaño', () => {
    expect(boardFiltersOf({ status: 'todo', type: 'bug', q: 'x', sort: 'dueDate', page: 3, pageSize: 50 })).toEqual({
      type: 'bug',
      q: 'x',
      sort: 'dueDate',
    });
  });
});
