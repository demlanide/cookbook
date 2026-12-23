import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';

import { t } from '@/i18n';
import { syncCookActivity } from './live-activity';
import { newTimer, pause as pauseT, restart as restartT, start as startT, status, type Timer } from './timer-math';

/**
 * Cook-mode timers for the whole app. They outlive the cook screen, so leaving to check
 * the recipe doesn't stop the rice. Each running timer has a local notification scheduled
 * for when it ends, which also covers a locked phone.
 */
const timers = new Map<string, Timer>();
const notificationIds = new Map<string, string>();
const listeners = new Set<() => void>();
let snapshot: Timer[] = [];

function emit() {
  snapshot = [...timers.values()];
  clock = Date.now();
  syncTicker();
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useTimers(recipeId: string): Timer[] {
  const all = useSyncExternalStore(subscribe, () => snapshot);
  return all.filter((x) => x.recipeId === recipeId);
}

/**
 * The time timers are drawn at. It moves once a second while any timer runs and jumps
 * to now whenever a timer changes, so renders stay pure and screens agree with each other.
 */
let clock = Date.now();
let ticker: ReturnType<typeof setInterval> | null = null;

function syncTicker() {
  const running = [...timers.values()].some((x) => x.endAt !== null);
  if (running && !ticker) {
    ticker = setInterval(() => {
      clock = Date.now();
      listeners.forEach((l) => l());
    }, 1000);
  } else if (!running && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

export function useNow(): number {
  return useSyncExternalStore(subscribe, () => clock);
}

async function notifyAtEnd(timer: Timer, recipeTitle: string) {
  await cancelNotification(timer.id);
  if (timer.endAt === null) return;
  const perm = await Notifications.getPermissionsAsync();
  const granted = perm.granted || (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) return;
  const id = await Notifications.scheduleNotificationAsync({
    content: {
      title: t('{label} is ready', { label: timer.label }),
      body: t('{title} · step {n}', { title: recipeTitle, n: timer.step + 1 }),
      sound: true,
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(timer.endAt) },
  });
  notificationIds.set(timer.id, id);
}

async function cancelNotification(timerId: string) {
  const id = notificationIds.get(timerId);
  if (id) {
    notificationIds.delete(timerId);
    await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
  }
}

/** Start, pause, resume or restart the timer of a step, depending on where it is. */
export function toggleTimer(opts: {
  recipeId: string;
  recipeTitle: string;
  step: number;
  label: string;
  seconds: number;
}) {
  const now = Date.now();
  const id = `${opts.recipeId}:${opts.step}`;
  const timer = timers.get(id) ?? newTimer(opts.recipeId, opts.step, opts.label, opts.seconds);
  const s = status(timer, now);
  const next = s === 'running' ? pauseT(timer, now) : s === 'done' ? restartT(timer, now) : startT(timer, now);
  timers.set(id, next);
  emit();
  notifyAtEnd(next, opts.recipeTitle).catch(() => undefined);
  syncCookActivity(opts.recipeId, opts.recipeTitle, [...timers.values()]).catch(() => undefined);
}

/** Drops all timers of a recipe, e.g. when the cook is finished. */
export function clearTimers(recipeId: string) {
  for (const timer of [...timers.values()]) {
    if (timer.recipeId === recipeId) {
      timers.delete(timer.id);
      cancelNotification(timer.id).catch(() => undefined);
    }
  }
  emit();
  syncCookActivity(recipeId, '', []).catch(() => undefined);
}
