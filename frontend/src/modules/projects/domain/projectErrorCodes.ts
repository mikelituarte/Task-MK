// Códigos de error del backend que el módulo trata de forma específica (plan-backend §8.3).
export const PROJECT_ERROR_CODES = {
  projectNotFound: 'PROJECT_NOT_FOUND',
  projectKeyTaken: 'PROJECT_KEY_TAKEN',
  projectArchived: 'PROJECT_ARCHIVED',
  quotaExceeded: 'QUOTA_EXCEEDED',
  forbidden: 'FORBIDDEN',
  invitationNotFound: 'INVITATION_NOT_FOUND',
  memberNotFound: 'MEMBER_NOT_FOUND',
  lastOwner: 'LAST_OWNER',
} as const;
