// Códigos de error del backend que el módulo trata de forma específica (plan-backend §8.3).
export const AUTH_ERROR_CODES = {
  accountTokenInvalid: 'ACCOUNT_TOKEN_INVALID',
  emailAlreadyRegistered: 'EMAIL_ALREADY_REGISTERED',
  invalidCurrentPassword: 'INVALID_CURRENT_PASSWORD',
  lastOwner: 'LAST_OWNER',
} as const;
