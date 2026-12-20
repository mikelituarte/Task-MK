// Reglas de los campos de un proyecto (openapi.yaml, `CreateProjectRequest`). El backend decide: el
// formulario las repite para no provocar un 400 evitable.
export const PROJECT_KEY_PATTERN = /^[A-Z]{2,6}$/u;
export const PROJECT_NAME_MIN = 3;
export const PROJECT_NAME_MAX = 100;
export const PROJECT_DESCRIPTION_MAX = 2000;

// Identificador de un recurso del backend: 24 hexadecimales en minúsculas. Otro formato da 400.
export const RESOURCE_ID_PATTERN = /^[0-9a-f]{24}$/u;

export function isResourceId(value: string): boolean {
  return RESOURCE_ID_PATTERN.test(value);
}

// Email al invitar (openapi.yaml, `InviteMemberRequest`).
export const INVITE_EMAIL_MAX = 254;
