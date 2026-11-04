/**
 * A cook-mode timer, stored as an end time while running so it stays right while the
 * phone is locked or the app is in the background.
 */
export type Timer = {
  id: string;
  recipeId: string;
  step: number;
  label: string;
  total: number;
  /** Epoch ms when it rings; null while paused or not started. */
  endAt: number | null;
  /** Seconds left while paused. */
  remaining: number;
};

export type TimerStatus = 'idle' | 'running' | 'paused' | 'done';

export function newTimer(recipeId: string, step: number, label: string, total: number): Timer {
  return { id: `${recipeId}:${step}`, recipeId, step, label, total, endAt: null, remaining: total };
}

export function secondsLeft(t: Timer, now: number): number {
  return t.endAt === null ? t.remaining : Math.max(0, (t.endAt - now) / 1000);
}

export function status(t: Timer, now: number): TimerStatus {
  if (secondsLeft(t, now) <= 0) return 'done';
  if (t.endAt !== null) return 'running';
  return t.remaining < t.total ? 'paused' : 'idle';
}

export function start(t: Timer, now: number): Timer {
  return { ...t, endAt: now + secondsLeft(t, now) * 1000 };
}

export function pause(t: Timer, now: number): Timer {
  return { ...t, endAt: null, remaining: secondsLeft(t, now) };
}

export function restart(t: Timer, now: number): Timer {
  return { ...t, endAt: now + t.total * 1000, remaining: t.total };
}
