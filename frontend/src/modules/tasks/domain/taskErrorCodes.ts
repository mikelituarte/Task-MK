// Códigos de error del backend que el módulo trata de forma específica (plan-backend §8.3).
export const TASK_ERROR_CODES = {
  taskNotFound: 'TASK_NOT_FOUND',
  projectNotFound: 'PROJECT_NOT_FOUND',
  projectArchived: 'PROJECT_ARCHIVED',
  quotaExceeded: 'QUOTA_EXCEEDED',
  assigneeNotMember: 'ASSIGNEE_NOT_MEMBER',
  forbidden: 'FORBIDDEN',
} as const;
