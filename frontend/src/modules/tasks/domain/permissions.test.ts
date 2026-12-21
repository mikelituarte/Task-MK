import { describe, expect, it } from 'vitest';

import { canDeleteTask } from './permissions';

const AUTHOR = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbb';

describe('canDeleteTask', () => {
  it('owner o autor; otro member, no; sin usuario, nadie', () => {
    expect(canDeleteTask({ reporterId: AUTHOR }, OTHER, true)).toBe(true);
    expect(canDeleteTask({ reporterId: AUTHOR }, AUTHOR, false)).toBe(true);
    expect(canDeleteTask({ reporterId: AUTHOR }, OTHER, false)).toBe(false);
    expect(canDeleteTask({ reporterId: AUTHOR }, undefined, true)).toBe(false);
  });
});
