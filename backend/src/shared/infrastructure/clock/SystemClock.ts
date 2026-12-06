import type { Clock } from '#src/shared/application/Clock.js';

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
