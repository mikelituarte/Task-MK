import type { SecurityEvent, SecurityEventLogger } from '#src/shared/application/SecurityEventLogger.js';
import type { Logger } from '#src/shared/infrastructure/logger/logger.js';

/**
 * Un JSON por evento, con `event`, `userId`, `ip`, `requestId` y `result` (plan-backend §8.9).
 * Es el audit log mínimo: infraestructura construye sus alertas sobre estos campos.
 */
export class PinoSecurityEventLogger implements SecurityEventLogger {
  constructor(private readonly logger: Logger) {}

  log(event: SecurityEvent): void {
    const entry = {
      securityEvent: true,
      event: event.event,
      userId: event.userId,
      ip: event.ip,
      requestId: event.requestId,
      result: event.result,
      ...(event.details === undefined ? {} : { details: event.details }),
    };
    if (event.result === 'success') {
      this.logger.info(entry, event.event);
    } else {
      this.logger.warn(entry, event.event);
    }
  }
}
