import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { SLOT_LABEL, slotForTime } from '@dinnershelf/shared';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Camera, ChevronLeft, Star } from '@/components/icons';
import { CircleButton, Display, Eyebrow, Italic, PrimaryButton, SwitchRow } from '@/components/ui';
import { logCookedMeal, plannedToday } from '@/db/meals';
import { getRecipe, logCook, setRecipeImage } from '@/db/repo';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { deleteCoverImage, saveLocalCover } from '@/lib/images';
import { pickPhoto, takePhoto } from '@/lib/photos';
import { clearTimers } from '@/lib/timers';
import { color, font, space, type } from '@/theme';
import { track } from '@/lib/events';

/** After the last step: a photo of the dish, a rating, and the cook goes into the history. */
export default function CookDoneScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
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
  const kcal = recipe.nutrition ? `, ${Math.round(recipe.nutrition.kcal)} kcal` : '';
  const logNote = log
    ? `Today · ${SLOT_LABEL[planned?.slot ?? slotForTime(new Date())]} · 1 serving${kcal}.` +
      (planned ? ' Marks the planned meal as eaten' : '')
    : 'Not counted in today';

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

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <CircleButton
          accessibilityLabel="Back to steps"
          onPress={() =>
            router.replace({
              pathname: '/recipe/[id]/cook',
              params: { id: recipe.id, servings: String(servings), step: String(Math.max(recipe.steps.length - 1, 0)) },
            })
          }
        >
          <ChevronLeft />
        </CircleButton>
        <Eyebrow>{minutes ? `Cooked in ${minutes} min` : 'Cooked'}</Eyebrow>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {photo ? (
          <View style={{ gap: 10 }}>
            <View style={styles.photo}>
              <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" />
            </View>
            <View style={styles.switchRow}>
              <Text style={[type.bodyMedium, { flex: 1 }]}>Use as the recipe photo</Text>
              <Switch
                value={cover}
                onValueChange={setUseAsCover}
                trackColor={{ true: color.ink, false: '#D8D7D2' }}
                accessibilityLabel="Use as the recipe photo"
              />
            </View>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => addPhoto('camera')}
            style={[styles.photo, styles.photoEmpty]}
          >
            <Camera size={24} />
            <Text style={styles.photoTitle}>Add a photo of your dish</Text>
            <Pressable accessibilityRole="button" onPress={() => addPhoto('library')} hitSlop={8}>
              <Text style={[type.small, { textDecorationLine: 'underline' }]}>or choose one from your photos</Text>
            </Pressable>
          </Pressable>
        )}

        <View style={{ gap: 6 }}>
          <Display size={44}>
            Bon <Italic>appétit</Italic>
          </Display>
          <Text style={[type.body, { color: color.muted, fontSize: 14 }]}>{recipe.title}</Text>
        </View>

        <View style={{ gap: 8 }}>
          <Eyebrow>How did it turn out?</Eyebrow>
          <View accessibilityRole="radiogroup" accessibilityLabel="Rating" style={{ flexDirection: 'row', gap: 6 }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable
                key={n}
                accessibilityRole="radio"
                accessibilityState={{ checked: rating === n }}
                accessibilityLabel={`${n} ${n === 1 ? 'star' : 'stars'}`}
                onPress={() => setRating(rating === n ? null : n)}
                style={styles.star}
              >
                <Star filled={rating !== null && n <= rating} />
              </Pressable>
            ))}
          </View>
        </View>

        <SwitchRow title="Log to Meals" note={logNote} value={log} onChange={setLogMeal} />
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 20) + 8 }]}>
        <PrimaryButton label={saving ? 'Saving…' : 'Done'} onPress={finish} disabled={saving} />
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            clearTimers(recipe.id);
            router.replace({ pathname: '/recipe/[id]/cook', params: { id: recipe.id, servings: String(servings) } });
          }}
        >
          <Text style={[type.link, { textAlign: 'center' }]}>Cook it again</Text>
        </Pressable>
      </View>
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
