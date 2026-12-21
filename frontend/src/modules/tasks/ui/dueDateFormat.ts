// `dueDate` en pantalla: solo la fecha, leída en UTC (D-37), para que no cambie de día según la zona
// del navegador.
import { formatDate } from '@/shared/lib';

export function formatDueDate(iso: string): string {
  return formatDate(iso, { dateStyle: 'medium', timeZone: 'UTC' });
}
