import { describe, expect, it } from 'vitest';

import { createLogger } from '#src/shared/infrastructure/logger/logger.js';
import { PinoSecurityEventLogger } from '#src/shared/infrastructure/logger/PinoSecurityEventLogger.js';
import { LogCapture } from '../../../../test/support/app.js';

describe('PinoSecurityEventLogger (plan-backend §8.9)', () => {
  it('escribe un JSON por evento con event, userId, ip, requestId y result', () => {
    const logs = new LogCapture();
    const events = new PinoSecurityEventLogger(createLogger({ level: 'info', nodeEnv: 'test' }, logs));
    events.log({
      event: 'auth.login.failed',
      userId: null,
      ip: '203.0.113.7',
      requestId: 'req-1',
      result: 'failure',
      details: { reason: 'invalid_credentials' },
    });
    events.log({ event: 'auth.logout', userId: 'u1', ip: '203.0.113.7', requestId: 'req-2', result: 'success' });

    expect(logs.entries()).toEqual([
      expect.objectContaining({
        level: 'warn',
        securityEvent: true,
        event: 'auth.login.failed',
        userId: null,
        ip: '203.0.113.7',
        requestId: 'req-1',
        result: 'failure',
        details: { reason: 'invalid_credentials' },
        msg: 'auth.login.failed',
      }),
      expect.objectContaining({ level: 'info', event: 'auth.logout', userId: 'u1', result: 'success' }),
    ]);
  });
});
