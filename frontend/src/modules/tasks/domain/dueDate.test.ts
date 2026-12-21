// `dueDate` en UTC (D-37), con la zona del proceso distinta de UTC: ni la fecha mostrada ni la
// enviada se desfasan un día.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { dueDateFromInput, dueDateToInput, isValidDueDateInput } from './dueDate';

beforeAll(() => {
  vi.stubEnv('TZ', 'America/Los_Angeles');
});
afterAll(() => {
  vi.unstubAllEnvs();
});

describe('dueDate', () => {
  it('la zona del proceso de test no es UTC', () => {
    expect(new Date('2027-03-01T00:00:00.000Z').getTimezoneOffset()).not.toBe(0);
  });

  it('convierte el valor del campo en la medianoche UTC del mismo día', () => {
    expect(dueDateFromInput('2027-03-01')).toBe('2027-03-01T00:00:00.000Z');
  });

  it('convierte la medianoche UTC en el mismo día del campo', () => {
    expect(dueDateToInput('2027-03-01T00:00:00.000Z')).toBe('2027-03-01');
    expect(dueDateToInput('2027-03-01T00:00:00Z')).toBe('2027-03-01');
    expect(dueDateToInput('no es una fecha')).toBe('');
  });

  it.each([
    ['2027-03-01', true],
    ['2000-01-01', true],
    ['2099-12-31', true],
    ['1999-12-31', false],
    ['2100-01-01', false],
    ['2027-02-30', false],
    ['2027-13-01', false],
    ['2027-3-1', false],
    ['', false],
  ])('%s es válida: %s', (value, valid) => {
    expect(isValidDueDateInput(value)).toBe(valid);
  });
});
