// Reglas de campo de los formularios de proyecto (plan-frontend F5, tarea 4; openapi.yaml). El
// backend recorta `name` y `description` antes de validar; `key` no se recorta ni se convierte.
import { z } from 'zod';

import { PROJECT_DESCRIPTION_MAX, PROJECT_KEY_PATTERN, PROJECT_NAME_MAX, PROJECT_NAME_MIN } from '../../domain';
import { projectsTexts } from '../texts';

const v = projectsTexts.validation;

export const keyField = z.string().regex(PROJECT_KEY_PATTERN, v.keyInvalid);

export const nameField = z.string().trim().min(PROJECT_NAME_MIN, v.nameTooShort).max(PROJECT_NAME_MAX, v.nameTooLong);

export const descriptionField = z.string().trim().max(PROJECT_DESCRIPTION_MAX, v.descriptionTooLong);
