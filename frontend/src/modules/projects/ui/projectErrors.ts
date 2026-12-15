// Mensajes de los errores de proyecto (plan-frontend F5, tarea 5; REQ-Z01, Z06, Z09). Un 404 no
// distingue un proyecto inexistente de uno sin acceso (SEC-015).
import { isAppError } from '@/shared/domain';
import { errorMessage } from '@/shared/ui/form/formErrors';

import { PROJECT_ERROR_CODES } from '../domain';

import { projectsTexts } from './texts';

export function projectErrorMessage(error: unknown): string {
  if (isAppError(error)) {
    if (error.code === PROJECT_ERROR_CODES.projectArchived) {
      return projectsTexts.errors.archived;
    }
    if (error.code === PROJECT_ERROR_CODES.quotaExceeded) {
      return projectsTexts.errors.quotaExceeded;
    }
    if (error.kind === 'forbidden') {
      return projectsTexts.errors.forbidden;
    }
    if (error.kind === 'notFound') {
      return projectsTexts.errors.notFound;
    }
  }
  return errorMessage(error);
}

export function isNotFound(error: unknown): boolean {
  return isAppError(error) && error.kind === 'notFound';
}
