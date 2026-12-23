import { describe, expect, it } from 'vitest';
import { FixedClock } from './fixed-clock.js';

describe('FixedClock', () => {
  it('always tells the same time', () => {
    const clock = new FixedClock(new Date('2026-01-10T09:00:00Z'));

    expect(clock.now()).toEqual(new Date('2026-01-10T09:00:00Z'));
    expect(clock.now()).toEqual(new Date('2026-01-10T09:00:00Z'));
  });

  it('returns a new Date each time, so changing one does not break the clock', () => {
    const clock = new FixedClock(new Date('2026-01-10T09:00:00Z'));

    const first = clock.now();
    first.setFullYear(1999);

    expect(clock.now()).toEqual(new Date('2026-01-10T09:00:00Z'));
  });

  it('moves to the time it is set to', () => {
    const clock = new FixedClock(new Date('2026-01-10T09:00:00Z'));

    clock.setTo(new Date('2026-01-10T10:30:00Z'));

    expect(clock.now()).toEqual(new Date('2026-01-10T10:30:00Z'));
  });
});
