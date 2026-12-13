import { describe, expect, it, vi } from 'vitest';

import { createSessionEvents } from './sessionEvents';

describe('createSessionEvents', () => {
  it('avisa a las reacciones registradas y deja de avisar al retirarlas', () => {
    const events = createSessionEvents();
    const handler = vi.fn();
    const unregister = events.onSessionEnded(handler);

    events.emitSessionEnded();
    unregister();
    events.emitSessionEnded();

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('una reacción que falla no impide las demás', async () => {
    const events = createSessionEvents();
    const failing = vi.fn(() => {
      throw new Error('fallo');
    });
    const next = vi.fn();
    events.onSessionEnded(failing);
    events.onSessionEnded(next);
    const queued: (() => void)[] = [];
    vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((callback) => queued.push(callback));

    events.emitSessionEnded();

    expect(next).toHaveBeenCalledTimes(1);
    expect(queued).toHaveLength(1);
    await Promise.resolve();
  });
});
