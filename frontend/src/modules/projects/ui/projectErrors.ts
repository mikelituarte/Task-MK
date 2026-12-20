// Mensajes de los errores de proyecto (plan-frontend F5 y F6; REQ-Z01, Z06, Z09). Un 404 no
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

// Errores de miembros e invitaciones del proyecto (plan-frontend F6). Aquí `QUOTA_EXCEEDED` es la
// cuota de 100 miembros, no la de 50 proyectos.
export function membershipErrorMessage(error: unknown): string {
  if (isAppError(error)) {
    switch (error.code) {
      case PROJECT_ERROR_CODES.quotaExceeded:
        return projectsTexts.invite.quotaExceeded;
      case PROJECT_ERROR_CODES.lastOwner:
        return projectsTexts.errors.lastOwner;
      case PROJECT_ERROR_CODES.memberNotFound:
        return projectsTexts.errors.memberGone;
      case PROJECT_ERROR_CODES.invitationNotFound:
        return projectsTexts.pendingInvitations.gone;
      default:
        break;
    }
  }
  return projectErrorMessage(error);
}

// Errores al aceptar o rechazar una invitación propia (`/invitations`).
export function myInvitationErrorMessage(error: unknown): string {
  if (isAppError(error)) {
    switch (error.code) {
      case PROJECT_ERROR_CODES.invitationNotFound:
        return projectsTexts.myInvitations.gone;
      case PROJECT_ERROR_CODES.projectArchived:
        return projectsTexts.myInvitations.archived;
      case PROJECT_ERROR_CODES.quotaExceeded:
        return projectsTexts.myInvitations.quotaExceeded;
      default:
        break;
    }
  }
  return errorMessage(error);
}
