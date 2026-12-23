import type { LiveActivity } from 'expo-widgets';
import { Platform } from 'react-native';

import { formatClock } from '@dinnershelf/shared';

import { t, tn } from '@/i18n';
import type { CookTimerProps } from '@/widgets/cook-timer-activity';

import { secondsLeft, type Timer } from './timer-math';

/**
 * One Live Activity per recipe, showing the timer that rings next (or the paused one).
 * Optional: in Expo Go or on systems without Live Activities it quietly does nothing.
 */
const activities = new Map<string, LiveActivity<CookTimerProps>>();

function factory() {
  // Live Activities are iOS-only. Elsewhere the module's top level throws, and Metro reports that
  // as a fatal error before any catch below runs, so it must never be required there.
  if (Platform.OS !== 'ios') return null;
  try {
    // Loaded lazily: the native module only exists in a development or store build.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/widgets/cook-timer-activity')
      .default as import('expo-widgets').LiveActivityFactory<CookTimerProps>;
  } catch {
    return null;
  }
}

export async function syncCookActivity(recipeId: string, recipeTitle: string, timers: Timer[]) {
  const f = factory();
  if (!f) return;
  const now = Date.now();
  const live = timers.filter((x) => x.recipeId === recipeId && secondsLeft(x, now) > 0);
  const current = activities.get(recipeId);
  try {
    if (live.length === 0) {
      if (current) {
        activities.delete(recipeId);
        await current.end('immediate');
      }
      return;
    }
    const running = live.filter((x) => x.endAt !== null).sort((a, b) => a.endAt! - b.endAt!);
    const shown = running[0] ?? live[0];
    const others = Math.max(0, running.length - 1);
    const props: CookTimerProps = {
      title: recipeTitle,
      label: shown.label,
      step: shown.step + 1,
      startedAt: shown.endAt !== null ? shown.endAt - shown.total * 1000 : now,
      endsAt: shown.endAt ?? now + shown.remaining * 1000,
      pausedAt: shown.endAt === null ? formatClock(shown.remaining) : '',
      others,
      text: {
        stepCaps: t('STEP {n}', { n: shown.step + 1 }),
        step: t('Step {n}', { n: shown.step + 1 }),
        caption:
          shown.endAt === null
            ? t('Paused · {label}', { label: shown.label })
            : others > 0
              ? `${shown.label} · ${tn(others, '{n} more running', '{n} more running')}`
              : shown.label,
      },
    };
    const stale = shown.endAt !== null ? new Date(shown.endAt) : undefined;
    if (current) await current.update(props, stale);
    else activities.set(recipeId, f.start(props, `dinnershelf://recipe/${recipeId}/cook?step=${shown.step}`, stale));
  } catch {
    // Live Activities turned off in Settings, or not supported: the notification still rings.
  }
}
