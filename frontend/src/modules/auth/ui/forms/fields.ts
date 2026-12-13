// Reglas de campo compartidas por los esquemas (plan-frontend F4, tarea 8; openapi.yaml).
// La contraseña nueva no tiene reglas de composición: el backend decide además si es común o
// coincide con el email o el nombre, y responde 400 con `details`.
import { z } from 'zod';

import { authTexts } from '../texts';

const v = authTexts.validation;

export const NEW_PASSWORD_MIN = 15;
export const PASSWORD_MAX = 128;
export const NAME_MIN = 2;
export const NAME_MAX = 80;

export const newPasswordField = z
  .string()
  .min(NEW_PASSWORD_MIN, v.newPasswordTooShort)
  .max(PASSWORD_MAX, v.newPasswordTooLong);

// Contraseña ya existente (login, contraseña actual): solo presente y acotada.
export const existingPasswordField = z.string().min(1, v.passwordRequired).max(PASSWORD_MAX, v.passwordTooLong);

// El backend recorta los espacios de los extremos antes de validar.
export const nameField = z.string().trim().min(NAME_MIN, v.nameTooShort).max(NAME_MAX, v.nameTooLong);
