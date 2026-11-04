import { describe, expect, it } from 'vitest';

import { newTimer, pause, restart, secondsLeft, start, status } from './timer-math';

describe('cook timers', () => {
  const t0 = 1_000_000;
  const rice = newTimer('r1', 0, 'Rice', 900);

  it('counts down from the end time, whatever happened in between', () => {
    const running = start(rice, t0);
    expect(status(running, t0)).toBe('running');
    expect(secondsLeft(running, t0 + 48_000)).toBe(852);
    expect(status(running, t0 + 900_000)).toBe('done');
    expect(secondsLeft(running, t0 + 2_000_000)).toBe(0);
  });

  it('pauses and resumes where it left off', () => {
    const paused = pause(start(rice, t0), t0 + 100_000);
    expect(status(paused, t0 + 500_000)).toBe('paused');
    expect(secondsLeft(paused, t0 + 500_000)).toBe(800);
    const resumed = start(paused, t0 + 500_000);
    expect(secondsLeft(resumed, t0 + 600_000)).toBe(700);
  });

  it('restarts a finished timer from the top', () => {
    const done = start(rice, t0);
    const again = restart(done, t0 + 1_000_000);
    expect(secondsLeft(again, t0 + 1_000_000)).toBe(900);
    expect(status(newTimer('r1', 1, 'Oven', 60), t0)).toBe('idle');
  });
});
