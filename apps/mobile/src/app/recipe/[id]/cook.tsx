import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { convertTemperatures, formatClock, ingredientsInStep } from '@dinnershelf/shared';

import { stepWarning } from '@/lib/diet-copy';
import { DietWarning } from '@/components/diet-warning';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { SystemButton } from '@/components/system-button';
import { Eyebrow } from '@/components/ui';
import { getRecipe } from '@/db/repo';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { t, tn } from '@/i18n';
import { secondsLeft, status } from '@/lib/timer-math';
import { toggleTimer, useNow, useTimers } from '@/lib/timers';
import { STRIP_EDGE, useCompact, useNarrow, useScreen, useTop } from '@/lib/screen';
import { ingredientAmount } from '@/lib/format';
import { color, font, space, type } from '@/theme';
import { Line } from '@/components/line';

/** Step-by-step cooking: big text, what this step needs, built-in timers, screen stays on. */
export default function CookScreen() {
  useKeepAwake();
  const insets = useSafeAreaInsets();
  const safeTop = useTop();
  const compact = useCompact();
  const narrow = useNarrow();
  const { pages, page, broad, side, strip, stripTop } = useScreen();
  // On two pages the cross goes under the clock, where every other page has its way back.
  const crossAside = pages && side;
  // Room for the ingredients next to the step (under it when upright): nothing to switch.
  const both = pages || broad;
  const params = useLocalSearchParams<{ id: string; servings?: string; step?: string }>();
  const recipe = useDbQuery((db) => getRecipe(db, params.id), [params.id]);
  const settings = useDbQuery(getSettings, []);
  const [step, setStep] = useState(() => Math.max(0, Number(params.step ?? 0) || 0));
  const [showIng, setShowIng] = useState(false);
  const [startedAt] = useState(() => Date.now());
  // Timer lengths changed before starting, by step.
  const [lengths, setLengths] = useState<Record<number, number>>({});
  const timers = useTimers(params.id);
  const now = useNow();

  if (!recipe) return <View style={styles.screen} />;

  const servings = Number(params.servings) || recipe.servings;
  const total = recipe.steps.length;
  const i = Math.min(step, Math.max(total - 1, 0));
  const s = recipe.steps[i];
  const last = i >= total - 1;
  const units = settings?.units ?? undefined;
  const amount = (ing: (typeof recipe.ingredients)[number]) => ingredientAmount(ing, recipe.servings, servings, units);
  const uses = s ? ingredientsInStep(s.text, recipe.ingredients) : [];
  const warning = s && settings ? stepWarning(s.text, recipe.ingredients, settings) : null;
  const timer = timers.find((x) => x.step === i);
  const others = timers.filter((x) => x.step !== i && (x.endAt !== null || status(x, now) === 'done'));
  const go = (n: number) => {
    setStep(n);
    setShowIng(false);
  };

  const panel = (
    <View style={styles.ingPanel}>
      <Line style={type.small}>{tn(servings, 'For {n} servings', 'For {n} servings')}</Line>
      {recipe.ingredients.map((ing, k) => (
        <View key={`${ing.name}-${k}`} style={styles.ingLine}>
          <Text style={[type.body, { flex: 1 }, both && uses.includes(ing) && { fontFamily: font.semibold }]}>
            {ing.name}
          </Text>
          <Line style={[type.body, { color: color.muted }]}>{amount(ing)}</Line>
        </View>
      ))}
    </View>
  );

  const cross = <SystemButton kind="close" label={t('Exit cook mode')} onPress={() => router.back()} />;

  const steps = (
    <View style={[styles.screen, { paddingTop: safeTop + 8 }]}>
      <View style={[styles.header, !!crossAside && { justifyContent: 'center' }]}>
        {!crossAside && cross}
        <Eyebrow>{total ? t('Step {n} of {total}', { n: i + 1, total }) : t('No steps')}</Eyebrow>
        {both ? (
          !crossAside && <View style={{ width: 44 }} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: showIng }}
            onPress={() => setShowIng((v) => !v)}
            style={[styles.ingBtn, showIng && styles.ingBtnOn]}
          >
            <Line style={[styles.ingBtnText, showIng && { color: color.onTonal }]}>{t('Ingredients')}</Line>
          </Pressable>
        )}
      </View>

      <View style={styles.segments} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {recipe.steps.map((_, k) => (
          <View key={k} style={[styles.segment, { backgroundColor: k <= i ? color.mark : color.borderSoft }]} />
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {others.length > 0 && (
          <View style={styles.others} accessibilityLabel={t('Other timers')}>
            {others.map((o) => {
              const done = status(o, now) === 'done';
              return (
                <Pressable
                  key={o.id}
                  accessibilityRole="button"
                  accessibilityLabel={
                    done
                      ? t('{label} timer finished, go to step {n}', { label: o.label, n: o.step + 1 })
                      : t('{label} timer {time} left, go to step {n}', {
                          label: o.label,
                          time: formatClock(secondsLeft(o, now)),
                          n: o.step + 1,
                        })
                  }
                  onPress={() => go(o.step)}
                  style={[styles.otherChip, done && styles.otherDone]}
                >
                  <Text style={[styles.otherText, done && { color: color.onTonal }]}>
                    {t('Step {n}', { n: o.step + 1 })} · {o.label}
                  </Text>
                  <Line style={[styles.otherTime, done && { color: color.onTonal }]}>
                    {done ? t('Done') : formatClock(secondsLeft(o, now))}
                  </Line>
                </Pressable>
              );
            })}
          </View>
        )}

        {showIng && !both ? (
          panel
        ) : s ? (
          <View style={{ gap: 16 }}>
            <Text style={type.small}>{recipe.title}</Text>
            <Text style={[styles.bigNum, compact && styles.bigNumCompact]} accessibilityElementsHidden>
              {i + 1}
            </Text>
            <Text style={[styles.stepText, compact && { fontSize: 25, lineHeight: 31 }]}>
              {units ? convertTemperatures(s.text, units) : s.text}
            </Text>
            {warning && <DietWarning title={warning} />}

            {uses.length > 0 && !pages && (
              <View style={{ gap: 8 }}>
                <Eyebrow>{t('You’ll need')}</Eyebrow>
                <View style={styles.chips}>
                  {uses.map((u, k) => (
                    <View key={`${u.name}-${k}`} style={styles.chip}>
                      <Text style={styles.chipText}>
                        {u.name.split(',')[0]}
                        {amount(u) ? ` · ${amount(u)}` : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {s.timerSeconds && (
              <TimerCard
                seconds={lengths[i] ?? s.timerSeconds}
                label={s.timerLabel ?? t('Timer')}
                left={timer ? secondsLeft(timer, now) : (lengths[i] ?? s.timerSeconds)}
                state={timer ? status(timer, now) : 'idle'}
                onAdjust={(seconds) => setLengths({ ...lengths, [i]: seconds })}
                onToggle={() =>
                  toggleTimer({
                    recipeId: recipe.id,
                    recipeTitle: recipe.title,
                    step: i,
                    label: s.timerLabel ?? t('Step {n}', { n: i + 1 }),
                    seconds: lengths[i] ?? s.timerSeconds!,
                  })
                }
              />
            )}
          </View>
        ) : (
          <Text style={type.body}>{t('This recipe has no steps yet. Add them in Edit recipe.')}</Text>
        )}
        {broad && s && panel}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 20) + 8 }, broad && narrow]}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Previous step')}
            disabled={i === 0}
            onPress={() => go(i - 1)}
            style={styles.prev}
          >
            <ChevronLeft color={i === 0 ? color.borderStrong : color.ink} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              last
                ? router.replace({
                    pathname: '/recipe/[id]/done',
                    params: { id: recipe.id, servings: String(servings), started: String(startedAt) },
                  })
                : go(i + 1)
            }
            style={styles.next}
          >
            <Line style={styles.nextText}>{last ? t('Finish') : t('Next step')}</Line>
            {!last && <ChevronRight size={16} color={color.onInk} />}
          </Pressable>
        </View>
        <Text style={[type.small, { textAlign: 'center' }]}>
          {t('Timers keep running between steps. You get a notification when one ends.')}
        </Text>
      </View>
    </View>
  );
  if (!pages) return steps;
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: color.bg }}>
      <ScrollView
        style={{ flexGrow: 0, flexShrink: 0, width: page }}
        contentContainerStyle={{
          padding: space.gutter,
          paddingTop: safeTop + 16,
          paddingBottom: insets.bottom + 24,
          gap: 12,
        }}
      >
        <Eyebrow>{t('Ingredients')}</Eyebrow>
        {panel}
      </ScrollView>
      <View style={{ flex: 1 }}>{steps}</View>
      {side && (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            [side]: STRIP_EDGE - strip,
            width: strip - STRIP_EDGE,
            top: stripTop,
            alignItems: 'center',
          }}
        >
          {cross}
        </View>
      )}
    </View>
  );
}

/** Minutes under an hour step by one, longer ones by five; short ones by 30 seconds. */
function nudge(seconds: number, dir: 1 | -1): number {
  const step = seconds < 180 ? 30 : seconds < 3600 ? 60 : 300;
  const next = dir > 0 ? Math.floor(seconds / step) * step + step : Math.ceil(seconds / step) * step - step;
  return Math.min(Math.max(next, 30), 6 * 3600);
}

function TimerCard({
  seconds,
  label,
  left,
  state,
  onAdjust,
  onToggle,
}: {
  seconds: number;
  label: string;
  left: number;
  state: 'idle' | 'running' | 'paused' | 'done';
  onAdjust: (seconds: number) => void;
  onToggle: () => void;
}) {
  const idle = state === 'idle';
  const caption =
    state === 'running' ? t('Running · {label}', { label }) : state === 'done' ? t('Done · {label}', { label }) : label;
  const button =
    state === 'running'
      ? t('Pause timer')
      : state === 'paused'
        ? t('Resume')
        : state === 'done'
          ? t('Restart')
          : t('Start timer');
  return (
    <View style={[styles.timer, state === 'done' && { borderColor: color.accent }]}>
      <View style={styles.timerRow}>
        {idle && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Shorter')}
            disabled={seconds <= 30}
            onPress={() => onAdjust(nudge(seconds, -1))}
            hitSlop={6}
            style={[styles.adjust, seconds <= 30 && { opacity: 0.35 }]}
          >
            <Text style={styles.adjustText}>−</Text>
          </Pressable>
        )}
        <View style={{ flex: 1, alignItems: idle ? 'center' : 'flex-start' }}>
          <Text
            style={styles.timerClock}
            accessibilityLabel={idle ? formatClock(seconds) : t('{time} left', { time: formatClock(left) })}
          >
            {formatClock(idle ? seconds : left)}
          </Text>
          <Line style={type.small}>{caption}</Line>
        </View>
        {idle && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Longer')}
            onPress={() => onAdjust(nudge(seconds, 1))}
            hitSlop={6}
            style={styles.adjust}
          >
            <Text style={styles.adjustText}>+</Text>
          </Pressable>
        )}
      </View>
      <Pressable accessibilityRole="button" onPress={onToggle} style={[styles.timerBtn, idle && styles.timerBtnWide]}>
        <Line style={styles.timerBtnText}>{button}</Line>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  header: {
    height: 44,
    paddingHorizontal: space.gutter,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ingBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  ingBtnOn: { backgroundColor: color.tonal, borderColor: color.tonal },
  ingBtnText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  segments: { flexDirection: 'row', gap: 4, paddingHorizontal: space.gutter, paddingTop: 18 },
  segment: { flex: 1, height: 4, borderRadius: 2 },
  body: { paddingHorizontal: space.gutter, paddingTop: 18, paddingBottom: 30, gap: 18 },
  others: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  otherChip: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.ink,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  otherDone: { backgroundColor: color.accent, borderColor: color.accent },
  otherText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  otherTime: { fontFamily: font.semibold, fontSize: 13, color: color.ink, fontVariant: ['tabular-nums'] },
  ingPanel: { padding: 16, borderRadius: 20, backgroundColor: color.surface, gap: 2 },
  ingLine: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: color.borderSoft,
  },
  // Bodoni's digits sit high in the line box; pull the step text up under the number.
  bigNum: {
    fontFamily: font.displayItalic,
    fontSize: 96,
    // Tall enough for the top of the digits; a shorter line cuts them off.
    lineHeight: 132,
    color: color.accent,
    marginTop: -14,
    marginBottom: -42,
    // The italic digits lean out of their box; this keeps "4" and "7" whole.
    alignSelf: 'flex-start',
    paddingRight: 20,
  },
  // Two-thirds size for short screens, same proportions so the digits stay whole.
  bigNumCompact: { fontSize: 64, lineHeight: 88, marginTop: -9, marginBottom: -28, paddingRight: 14 },
  stepText: { fontFamily: font.display, fontSize: 30, lineHeight: 37, color: color.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: color.surface,
    justifyContent: 'center',
  },
  chipText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  timer: {
    padding: 14,
    paddingLeft: 20,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: color.ink,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
  },
  timerRow: { flex: 1, minWidth: 160, flexDirection: 'row', alignItems: 'center', gap: 10 },
  adjust: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adjustText: { fontFamily: font.medium, fontSize: 22, lineHeight: 26, color: color.ink },
  timerBtnWide: { flexBasis: '100%', alignItems: 'center' },
  timerClock: {
    fontFamily: font.display,
    fontSize: 38,
    lineHeight: 46,
    color: color.ink,
    fontVariant: ['tabular-nums'],
  },
  timerBtn: {
    height: 48,
    paddingHorizontal: 20,
    borderRadius: 24,
    backgroundColor: color.tonal,
    justifyContent: 'center',
  },
  timerBtnText: { fontFamily: font.medium, fontSize: 14, color: color.onTonal },
  footer: { paddingHorizontal: space.gutter, paddingTop: 12, gap: 12 },
  prev: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  next: {
    flex: 1,
    height: 56,
    borderRadius: 28,
    backgroundColor: color.ink,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  nextText: { fontFamily: font.medium, fontSize: 16, color: color.onInk },
});
