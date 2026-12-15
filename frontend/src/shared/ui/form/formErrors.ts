// Errores del backend en los formularios (plan-frontend F4, tarea 8; D-16, D-40). Los usan todos los
// módulos (§3.4, regla 5: lo que comparten dos módulos vive en `shared`).
//
// - Los `details` de un 400 se asignan a los campos del formulario con `setError`.
// - Lo que no corresponde a un campo se muestra como mensaje general.
// - Un 429 muestra la espera de `Retry-After` (D-40).
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

import { isAppError } from '@/shared/domain';
import { sharedTexts } from '@/shared/ui/texts';

export function hasErrorCode(error: unknown, code: string): boolean {
  return isAppError(error) && error.code === code;
}

export function errorMessage(error: unknown): string {
  if (!isAppError(error)) {
    return sharedTexts.states.unexpectedError;
  }
  if (error.kind === 'rateLimited') {
    return error.retryAfter !== undefined && error.retryAfter > 0
      ? sharedTexts.form.rateLimited(error.retryAfter)
      : sharedTexts.form.rateLimitedNoDelay;
  }
  return error.message;
}

// Asigna los `details` que corresponden a `fields`. Devuelve `true` si ha asignado alguno.
export function applyFieldErrors<Values extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<Values>,
  fields: readonly Path<Values>[],
): boolean {
  if (!isAppError(error) || error.kind !== 'validation') {
    return false;
  }
  let applied = false;
  for (const detail of error.details) {
    const field = fields.find((name) => name === detail.field);
    if (field !== undefined) {
      setError(field, { type: 'server', message: detail.message }, { shouldFocus: !applied });
      applied = true;
    }
  }
  return applied;
}
