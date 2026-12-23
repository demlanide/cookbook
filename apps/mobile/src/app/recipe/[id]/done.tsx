import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { SLOT_LABEL, slotForTime } from '@dinnershelf/shared';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Camera, Star } from '@/components/icons';
import { PageBar } from '@/components/page-bar';
import { SystemButton } from '@/components/system-button';
import { Display, Eyebrow, Italic, PrimaryButton, SwitchRow } from '@/components/ui';
import { logCookedMeal, plannedToday } from '@/db/meals';
import { getRecipe, logCook, setRecipeImage } from '@/db/repo';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { num, rich, t, tn } from '@/i18n';
import { deleteCoverImage, saveLocalCover } from '@/lib/images';
import { pickPhoto, takePhoto } from '@/lib/photos';
import { clearTimers } from '@/lib/timers';
import { useNarrow, useScreen, useTop } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { track } from '@/lib/events';
import { Line } from '@/components/line';

/** After the last step: a photo of the dish, a rating, and the cook goes into the history. */
export default function CookDoneScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const safeTop = useTop();
  const { pages, page, broad, side } = useScreen();
  const narrow = useNarrow();
  const params = useLocalSearchParams<{ id: string; servings?: string; started?: string }>();
  const recipe = useDbQuery((d) => getRecipe(d, params.id), [params.id]);
  const [rating, setRating] = useState<number | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [useAsCover, setUseAsCover] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const settings = useDbQuery(getSettings, []);
  const planned = useDbQuery((d) => plannedToday(d, params.id), [params.id]);
  const [logMeal, setLogMeal] = useState<boolean | null>(null);
  const [endedAt] = useState(() => Date.now());

  if (!recipe || !settings || planned === undefined) return <View style={styles.screen} />;

  const servings = Number(params.servings) || recipe.servings;
  const started = Number(params.started);
  const minutes = started ? Math.max(1, Math.round((endedAt - started) / 60_000)) : null;
  // A photo of your own dish replaces the placeholder color by default, not a creator's cover.
  const cover = useAsCover ?? !recipe.imageUri;
  // Counted by default when it was planned for today or the cook tracks calories.
  const log = logMeal ?? (planned !== null || settings.tracking);
  const meal = t(SLOT_LABEL[planned?.slot ?? slotForTime(new Date())]);
  const logNote = log
    ? (recipe.nutrition
        ? t('Today · {meal} · 1 serving, {n} kcal.', { meal, n: num(Math.round(recipe.nutrition.kcal)) })
        : t('Today · {meal} · 1 serving.', { meal })) + (planned ? ` ${t('Marks the planned meal as eaten')}` : '')
    : t('Not counted in today');

  const addPhoto = async (from: 'camera' | 'library') => {
    const p = from === 'camera' ? await takePhoto() : await pickPhoto();
    if (p) setPhoto(p.uri);
  };

  const finish = async () => {
    setSaving(true);
    try {
      await logCook(db, { recipeId: recipe.id, minutes, servings, rating });
      track('cook_finished', { rcpId: recipe.rcpId });
      if (log) await logCookedMeal(db, recipe, servings);
      if (photo && cover) {
        const uri = saveLocalCover(photo, recipe.id);
        if (uri) {
          await setRecipeImage(db, recipe.id, uri);
          deleteCoverImage(recipe.imageUri);
        }
      }
      clearTimers(recipe.id);
      if (log) {
        router.dismissAll();
        router.navigate('/meals');
      } else router.back();
    } finally {
      setSaving(false);
    }
  };

  const dish = photo ? (
    <View style={{ gap: 10 }}>
      <View style={styles.photo}>
        <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" />
      </View>
      <View style={styles.switchRow}>
        <Line style={[type.bodyMedium, { flex: 1 }]}>{t('Use as the recipe photo')}</Line>
        <Switch
          value={cover}
          onValueChange={setUseAsCover}
          trackColor={{ true: color.ink, false: '#D8D7D2' }}
          accessibilityLabel={t('Use as the recipe photo')}
        />
      </View>
    </View>
  ) : (
    <Pressable accessibilityRole="button" onPress={() => addPhoto('camera')} style={[styles.photo, styles.photoEmpty]}>
      <Camera size={24} />
      <Line style={styles.photoTitle}>{t('Add a photo of your dish')}</Line>
      <Pressable accessibilityRole="button" onPress={() => addPhoto('library')} hitSlop={8}>
        <Line style={[type.small, { textDecorationLine: 'underline' }]}>{t('or choose one from your photos')}</Line>
      </Pressable>
    </Pressable>
  );

  const toSteps = () =>
    router.replace({
      pathname: '/recipe/[id]/cook',
      params: { id: recipe.id, servings: String(servings), step: String(Math.max(recipe.steps.length - 1, 0)) },
    });
  const rest = (
    <View style={[styles.screen, { paddingTop: safeTop + 8 }]}>
      <View style={[styles.header, !!side && { justifyContent: 'center' }]}>
        {!side && <SystemButton kind="back" label={t('Back to steps')} onPress={toSteps} />}
        <Eyebrow>{minutes ? t('Cooked in {n} min', { n: minutes }) : t('Cooked')}</Eyebrow>
        {!side && <View style={{ width: 44 }} />}
      </View>

      <ScrollView contentContainerStyle={[styles.body, broad && narrow]}>
        {!pages && dish}

        <View style={{ gap: 6 }}>
          <Display fit size={44}>
            {rich(t('Bon *appétit*'), (s) => (
              <Italic>{s}</Italic>
            ))}
          </Display>
          <Text style={[type.body, { color: color.muted, fontSize: 14 }]}>{recipe.title}</Text>
        </View>

        <View style={{ gap: 8 }}>
          <Eyebrow>{t('How did it turn out?')}</Eyebrow>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t('Rating')}
            style={{ flexDirection: 'row', gap: 6 }}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable
                key={n}
                accessibilityRole="radio"
                accessibilityState={{ checked: rating === n }}
                accessibilityLabel={tn(n, '{n} star', '{n} stars')}
                onPress={() => setRating(rating === n ? null : n)}
                style={styles.star}
              >
                <Star filled={rating !== null && n <= rating} />
              </Pressable>
            ))}
          </View>
        </View>

        <SwitchRow title={t('Log to Meals')} note={logNote} value={log} onChange={setLogMeal} />
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 20) + 8 }, broad && narrow]}>
        <PrimaryButton label={saving ? t('Saving…') : t('Done')} onPress={finish} disabled={saving} />
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            clearTimers(recipe.id);
            router.replace({ pathname: '/recipe/[id]/cook', params: { id: recipe.id, servings: String(servings) } });
          }}
        >
          <Line style={[type.link, { textAlign: 'center' }]}>{t('Cook it again')}</Line>
        </Pressable>
      </View>
      {/* With the clock at the side, the way back is under it, as on every page. */}
      {!!side && <PageBar label={t('Back to steps')} onBack={toSteps} />}
    </View>
  );
  if (!pages) return rest;
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: color.bg }}>
      <View style={{ width: page, padding: space.gutter, justifyContent: 'center' }}>{dish}</View>
      {rest}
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
  body: { paddingHorizontal: space.gutter, paddingTop: 18, paddingBottom: 30, gap: 20 },
  photo: {
    height: 200,
    borderTopLeftRadius: 110,
    borderTopRightRadius: 110,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
    overflow: 'hidden',
    backgroundColor: color.surface,
  },
  photoEmpty: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  photoTitle: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingHorizontal: space.gutter, paddingTop: 12, gap: 12 },
});
