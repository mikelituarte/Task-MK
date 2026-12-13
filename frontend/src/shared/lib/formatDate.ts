// Formato de fechas para la interfaz, en español de España (plan-frontend F2, tarea 5).
const LOCALE = 'es-ES';

const DEFAULT_OPTIONS: Intl.DateTimeFormatOptions = { dateStyle: 'medium' };

// Devuelve cadena vacía si la fecha no es válida, para no pintar «Invalid Date».
// Las fechas sin hora (`dueDate`, medianoche UTC, D-37) se formatean con `{ timeZone: 'UTC' }`
// para que no cambien de día según la zona del navegador.
export function formatDate(
  value: string | number | Date,
  options: Intl.DateTimeFormatOptions = DEFAULT_OPTIONS,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat(LOCALE, options).format(date);
}
