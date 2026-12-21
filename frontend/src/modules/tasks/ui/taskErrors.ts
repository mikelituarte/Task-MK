// Mensajes de los errores de tareas (plan-frontend F7, tarea 5; REQ-Z01, Z06, Z09). Un 404 no
// distingue una tarea inexistente, eliminada o de otro proyecto (SEC-015).
import { isAppError } from '@/shared/domain';
import { errorMessage } from '@/shared/ui/form/formErrors';

import { TASK_ERROR_CODES } from '../domain';

import { tasksTexts } from './texts';

const texts = tasksTexts.errors;

export function taskErrorMessage(error: unknown): string {
  if (isAppError(error)) {
    switch (error.code) {
      case TASK_ERROR_CODES.projectArchived:
        return texts.archived;
      case TASK_ERROR_CODES.quotaExceeded:
        return texts.quotaExceeded;
      case TASK_ERROR_CODES.assigneeNotMember:
        return texts.assigneeNotMember;
      case TASK_ERROR_CODES.projectNotFound:
        return texts.projectNotFound;
      default:
        break;
    }
    if (error.kind === 'notFound') {
      return texts.taskNotFound;
    }
    if (error.kind === 'forbidden') {
      return texts.forbidden;
    }
  }
  return errorMessage(error);
}

export function isNotFound(error: unknown): boolean {
  return isAppError(error) && error.kind === 'notFound';
}
