// `dueDate` (D-37): el `input type="date"` da `YYYY-MM-DD` y el backend espera la medianoche UTC de
// ese día con `Z`. La conversión es de texto a texto y en UTC: no depende de la zona del navegador.
import { DUE_DATE_MAX, DUE_DATE_MIN } from './rules';

const DATE_INPUT = /^(\d{4})-(\d{2})-(\d{2})$/u;

// Fecha de calendario real dentro del rango del backend (`2027-02-30` no lo es).
export function isValidDueDateInput(value: string): boolean {
  const match = DATE_INPUT.exec(value);
  if (!match || value < DUE_DATE_MIN || value > DUE_DATE_MAX) {
    return false;
  }
  const [, year, month, day] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// `2027-03-01` → `2027-03-01T00:00:00.000Z`.
export function dueDateFromInput(value: string): string {
  return `${value}T00:00:00.000Z`;
}

// Instante ISO → `YYYY-MM-DD` del día en UTC. Cadena vacía si no es una fecha.
export function dueDateToInput(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}
