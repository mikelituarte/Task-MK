import type { Id } from '#src/shared/domain/types.js';

/**
 * Catálogo de eventos de seguridad (plan-backend §8.9). Infraestructura construye
 * sus alertas sobre estos nombres: cambiarlos es un cambio de contrato.
 */
export const SECURITY_EVENTS = [
  'auth.login.succeeded',
  'auth.login.failed',
  'auth.registered',
  'auth.logout',
  'auth.password.changed',
  'auth.password.reset',
  'session.refresh.reused',
  'session.family.revoked',
  'abuse.csrf_invalid',
  'abuse.forbidden',
  'abuse.rate_limited',
  'account.disabled',
  'account.enabled',
  'account.deleted',
  'project.invitation.created',
  'project.invitation.cancelled',
  'project.invitation.accepted',
  'project.invitation.declined',
  'project.member.removed',
  'project.member.left',
  'project.member.role_changed',
  'project.archived',
  'project.unarchived',
  'task.deleted',
] as const;

export type SecurityEventName = (typeof SECURITY_EVENTS)[number];

export type SecurityEventResult = 'success' | 'failure';

/** Datos adicionales: nunca secretos, contraseñas, tokens ni texto libre del usuario. */
export type SecurityEventDetails = Readonly<Record<string, string | number | boolean | null>>;

export interface SecurityEvent {
  event: SecurityEventName;
  userId: Id | null;
  ip: string | null;
  requestId: string | null;
  result: SecurityEventResult;
  details?: SecurityEventDetails;
}

export interface SecurityEventLogger {
  log(event: SecurityEvent): void;
}

/** Origen de una operación para sus eventos: IP real (`req.ip`) y `requestId`. `null` en el CLI. */
export interface AuditContext {
  ip: string | null;
  requestId: string | null;
}
