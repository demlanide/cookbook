import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  convertTemperatures,
  findConflicts,
  type Ingredient,
  type Nutrition,
  type Recipe,
  type Step,
  type UnitSystem,
} from '@dinnershelf/shared';

import { conflictSummary } from '@/lib/diet-copy';
import { useAiConsent } from '@/components/ai-consent';
import { CollectionsSheet } from '@/components/collections-sheet';
import { DietWarning } from '@/components/diet-warning';
import { Basket, Check, ChevronRight, Play } from '@/components/icons';
import { CalorieNote } from '@/components/calorie-note';
import { EdgeGlass, GlassButton } from '@/components/glass';
import { LimitSheet } from '@/components/limit-sheet';
import { usePageTop, PageBar } from '@/components/page-bar';
import { RecipeActionsSheet } from '@/components/recipe-actions-sheet';
import { RecipeArt } from '@/components/recipe-art';
import { SystemButton } from '@/components/system-button';
import { Display, Italic, PrimaryButton, SecondaryButton } from '@/components/ui';
import { addRecipeToGroceries } from '@/db/groceries';
import { deleteRecipe, getRecipe, listCollections, setRecipeNotes, updateRecipe } from '@/db/repo';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { commas, gap, num, rich, t, tn } from '@/i18n';
import { OfflineError, swapIngredients } from '@/lib/api';
import { ingredientAmount, sourceLabel, splitTitle } from '@/lib/format';
import { useCompact, useScreen, useTop } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from '@/components/line';

type Tab = 'ing' | 'steps' | 'nut';
const TABS: [Tab, string][] = [
  ['ing', t('Ingredients')],
  ['steps', t('Method')],
  ['nut', t('Nutrition')],
];

export default function RecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const compact = useCompact();
  const safeTop = useTop();
  const { pages, page, broad } = useScreen();
  const db = useSQLiteContext();
  const recipe = useDbQuery((d) => getRecipe(d, id), [id]);
  const collections = useDbQuery(listCollections, []) ?? [];
  const settings = useDbQuery(getSettings, []);
  const [toast, setToast] = useState<string | null>(null);
  // The toast sits just above the bottom bar, whatever its height.
  const [barHeight, setBarHeight] = useState(100);
  const [swapping, setSwapping] = useState(false);
  const ai = useAiConsent();
  const [limit, setLimit] = useState<{ limit: number; resetsAt: string } | null>(null);
  const [swapped, setSwapped] = useState<{
    summary: string;
    before: { ingredients: Ingredient[]; steps: Step[]; nutrition: Nutrition | null };
  } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  const [tab, setTab] = useState<Tab>('ing');
  const [servings, setServings] = useState<number | null>(null);
  const [sheet, setSheet] = useState<'collections' | 'actions' | null>(null);
  const [pastPhoto, setPastPhoto] = useState(false);

  if (!recipe) return <View style={styles.screen} />;
  if (recipe.removedAt) return <RemovedRecipe recipe={recipe} />;

  const serv = servings ?? recipe.servings;
  const underButtons = Math.max(insets.bottom - 6, 12);
  const startCooking = () =>
    router.push({ pathname: '/recipe/[id]/cook', params: { id: recipe.id, servings: String(serv) } });
  const inCollections = collections.filter((c) => recipe.collectionIds.includes(c.id)).map((c) => c.name);
  const [head, tail] = splitTitle(recipe.title);
  const eyebrow = [
    ...new Set([sourceLabel(recipe), recipe.source.platform === 'manual' ? null : recipe.source.author]),
    inCollections.length ? inCollections[0] + (inCollections.length > 1 ? ` +${inCollections.length - 1}` : '') : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const conflicts = settings ? findConflicts(recipe.ingredients, settings) : [];
  const warning = conflictSummary(conflicts);
  const draftWith = (patch: { ingredients: Ingredient[]; steps: Step[]; nutrition: Nutrition | null }) => ({
    title: recipe.title,
    source: recipe.source,
    totalMinutes: recipe.totalMinutes,
    servings: recipe.servings,
    ...patch,
  });

  /** "Swap": substitutes for what clashes (allergies first), saved to this recipe, with Undo. */
  const swap = async () => {
    const allergies = conflicts.filter((c) => c.kind === 'allergy');
    const target = allergies.length ? allergies : conflicts;
    const names = new Set(target.flatMap((c) => c.ingredients));
    const replace = recipe.ingredients.flatMap((ing, i) => (names.has(ing.name) ? [i] : []));
    const reason = target
      .map((c) => (c.kind === 'allergy' ? `${c.label.toLowerCase()} allergy` : `${c.label.toLowerCase()} diet`))
      .join(', ');
    // Nothing goes to the AI before the person allows it; "Not now" leaves the recipe as it is.
    if (!(await ai.ensure())) return;
    setSwapping(true);
    try {
      const res = await swapIngredients({
        title: recipe.title,
        servings: recipe.servings,
        ingredients: recipe.ingredients,
        steps: recipe.steps,
        replace,
        reason,
      });
      if (!res.ok && res.error === 'limit') {
        setLimit({ limit: res.limit ?? 10, resetsAt: res.resetsAt ?? new Date().toISOString() });
        return;
      }
      if (!res.ok) throw new Error('No swap');
      const before = { ingredients: recipe.ingredients, steps: recipe.steps, nutrition: recipe.nutrition };
      // The substitute moves the numbers a little; the swap brings the new ones along.
      await updateRecipe(
        db,
        recipe.id,
        draftWith({ ingredients: res.ingredients, steps: res.steps, nutrition: res.nutrition ?? recipe.nutrition }),
      );
      setSwapped({ summary: res.summary || t('Swapped'), before });
    } catch (err) {
      setToast(
        err instanceof OfflineError
          ? t('Can’t reach Dinner Shelf to find a swap')
          : t('Couldn’t find a swap. Try again.'),
      );
    } finally {
      setSwapping(false);
    }
  };
  const undoSwap = async () => {
    if (!swapped) return;
    await updateRecipe(db, recipe.id, draftWith(swapped.before));
    setSwapped(null);
  };
  // After a swap: allergens that are left, or else the diets it still doesn't fit.
  const left = (kind: 'allergy' | 'diet') =>
    conflicts.filter((c) => c.kind === kind).map((c) => t(c.label.toLowerCase()));
  const both = (xs: string[]) => xs.reduce((a, b) => t('{a} and {b}', { a, b }));
  const stillWrong = left('allergy').length
    ? t('Still has {list}.', { list: both(left('allergy')) })
    : left('diet').length
      ? t('Doesn’t fit your {diets} diet', { diets: both(left('diet')) })
      : '';
  const toGroceries = async () => {
    await addRecipeToGroceries(db, recipe, serv);
    setToast(
      tn(
        recipe.ingredients.length,
        '{n} ingredients for {servings} added to Groceries',
        '{n} ingredients for {servings} added to Groceries',
        { servings: serv },
      ),
    );
  };

  const photoHeight = broad ? 380 : compact ? 220 : 300;
  const photo = (
    <RecipeArt imageUri={recipe.imageUri} tone={recipe.tone} style={[styles.hero, { height: photoHeight }]} />
  );
  const summary = (
    <>
      <View style={{ gap: 6 }}>
        <Line style={type.source}>{eyebrow}</Line>
        <Display size={32}>
          {head}
          <Italic>{tail}</Italic>
        </Display>
      </View>

      <View style={styles.stats}>
        <Stat value={recipe.totalMinutes ? String(recipe.totalMinutes) : '–'} label={t('min')} />
        <Stat value={String(serv)} label={tn(serv, 'servings', 'servings')} />
        <Stat value={recipe.nutrition ? String(Math.round(recipe.nutrition.kcal)) : '–'} label={t('kcal')} />
        <Stat
          value={recipe.nutrition ? t('{n} g', { n: Math.round(recipe.nutrition.protein) }) : '–'}
          label={t('protein')}
          last
        />
      </View>

      {warning && (!swapped || stillWrong) && (
        <DietWarning
          title={warning.title}
          detail={warning.detail}
          action={swapping ? t('Finding…') : t('Swap')}
          onAction={swap}
          busy={swapping}
        />
      )}
      {swapped && (
        <View accessibilityRole="alert" style={styles.swapped}>
          <Check size={16} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontFamily: font.semibold, fontSize: 14, color: color.ink }}>{swapped.summary}</Text>
            <Text style={[type.small, { lineHeight: 17 }]}>
              {t('Saved to your copy.')}
              {stillWrong && gap + stillWrong}
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={undoSwap} style={styles.undo}>
            <Line style={{ fontFamily: font.medium, fontSize: 13, color: color.ink }}>{t('Undo')}</Line>
          </Pressable>
        </View>
      )}
    </>
  );
  const ingredients = (
    <Ingredients recipe={recipe} servings={serv} onServings={setServings} units={settings?.units ?? undefined} />
  );
  // Open wide, the Start cooking button is always right under the method: no need for a second one.
  const steps = (
    <Method recipe={recipe} onCook={pages ? undefined : startCooking} units={settings?.units ?? undefined} />
  );
  const rest = (
    <>
      {recipe.source.url && <SourceCard recipe={recipe} />}
      {recipe.source.recipeUrl && <FullRecipeLink url={recipe.source.recipeUrl} />}
      <Notes recipe={recipe} />
    </>
  );
  // With room for everything at once there are no tabs, so each part says what it is.
  const method = (
    <View style={{ gap: 14 }}>
      <Display fit size={26}>
        {t('Method')}
      </Display>
      {steps}
    </View>
  );
  const nutrition = (
    <View style={{ gap: 12 }}>
      <Display fit size={26}>
        {t('Nutrition')}
      </Display>
      <NutritionPanel nutrition={recipe.nutrition} />
    </View>
  );

  return (
    <View style={styles.screen}>
      {pages ? (
        // Open wide: what goes in on the left, what to do with it on the right, with the buttons.
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <ScrollView
            style={{ flexGrow: 0, flexShrink: 0, width: page }}
            contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          >
            {photo}
            <View style={styles.card}>
              {summary}
              {ingredients}
            </View>
          </ScrollView>
          <ScrollView
            contentContainerStyle={[styles.second, { paddingTop: safeTop + 12, paddingBottom: insets.bottom + 120 }]}
          >
            {method}
            {nutrition}
            {rest}
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          onScroll={(e) => setPastPhoto(e.nativeEvent.contentOffset.y > photoHeight - insets.top - 80)}
          scrollEventThrottle={32}
          contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
        >
          {photo}
          <View style={styles.card}>
            {summary}
            {broad ? (
              <>
                <View style={{ flexDirection: 'row', gap: 28, paddingTop: 6 }}>
                  <View style={{ flex: 1 }}>{ingredients}</View>
                  <View style={{ flex: 1 }}>{method}</View>
                </View>
                {nutrition}
              </>
            ) : (
              <>
                <View accessibilityRole="tablist" style={styles.tabs}>
                  {TABS.map(([key, label]) => {
                    const on = tab === key;
                    return (
                      <Pressable
                        key={key}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: on }}
                        onPress={() => setTab(key)}
                        style={[styles.tab, on && { backgroundColor: color.tonal }]}
                      >
                        <Line style={[styles.tabLabel, on && { color: color.onTonal }]}>{label}</Line>
                      </Pressable>
                    );
                  })}
                </View>

                {tab === 'ing' && ingredients}
                {tab === 'steps' && steps}
                {tab === 'nut' && <NutritionPanel nutrition={recipe.nutrition} />}
              </>
            )}
            {rest}
          </View>
        </ScrollView>
      )}
      <PageBar
        label={t('Back to library')}
        fade={pastPhoto}
        right={
          <>
            <SystemButton
              kind="saved"
              label={
                inCollections.length
                  ? t('Saved to {collections}, change collections', { collections: commas(inCollections) })
                  : t('Saved to Library, change collections')
              }
              onPress={() => setSheet('collections')}
            />
            <SystemButton kind="more" label={t('More: cooked, delete')} onPress={() => setSheet('actions')} />
          </>
        }
      />

      {toast && (
        <Pressable
          accessibilityRole="button"
          accessibilityLiveRegion="polite"
          onPress={() => {
            setToast(null);
            router.navigate('/groceries');
          }}
          style={[styles.toast, { bottom: barHeight + 10 }, pages && { left: page + space.gutter }]}
        >
          <Text style={[type.body, { color: color.onInk, flex: 1, fontSize: 14 }]}>{toast}</Text>
          <Line style={[type.link, { color: color.onInk }]}>{t('View')}</Line>
        </Pressable>
      )}
      <View
        onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
        style={[styles.bottomBar, { paddingBottom: underButtons }, pages && { left: page }]}
      >
        {/* As on the tabs: glass from the bottom of the screen to the middle of the buttons. */}
        <EdgeGlass style={[styles.bottomGlass, { height: underButtons + 28 }]} />
        <View style={[{ flexDirection: 'row', gap: 10 }, broad && styles.middle]}>
          <GlassButton
            label={t('Add ingredients to grocery list')}
            icon={<Basket size={20} />}
            iconOnly
            onPress={toGroceries}
          />
          <GlassButton
            label={t('Add to Meals')}
            onPress={() =>
              router.push({ pathname: '/meals/add', params: { recipeId: recipe.id, servings: String(serv) } })
            }
            style={{ flex: 1 }}
          />
          {recipe.steps.length > 0 && (
            <GlassButton
              main
              label={t('Start cooking')}
              icon={<Play size={13} color={color.onInk} />}
              onPress={startCooking}
              style={{ flex: 1.2 }}
            />
          )}
        </View>
      </View>

      <LimitSheet
        visible={!!limit}
        onClose={() => setLimit(null)}
        limit={limit?.limit ?? 10}
        resetsAt={limit?.resetsAt ?? new Date().toISOString()}
      />
      {ai.sheet}
      <CollectionsSheet
        visible={sheet === 'collections'}
        onClose={() => setSheet(null)}
        recipeId={recipe.id}
        recipeTitle={recipe.title}
        current={recipe.collectionIds}
      />
      <RecipeActionsSheet
        visible={sheet === 'actions'}
        onClose={() => setSheet(null)}
        recipe={recipe}
        collectionNames={inCollections}
      />
    </View>
  );
}

/**
 * A copy of a recipe its creator had taken down: what's left is the title, the credit and a way to
 * the original post. The ingredients, steps and photo are gone.
 */
function RemovedRecipe({ recipe }: { recipe: Recipe }) {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const pageTop = usePageTop();
  const [head, tail] = splitTitle(recipe.title);
  const credit = [...new Set([sourceLabel(recipe), recipe.source.platform === 'manual' ? null : recipe.source.author])]
    .filter(Boolean)
    .join(' · ');
  const remove = () =>
    Alert.alert(t('Delete from Library?'), undefined, [
      { text: t('Keep it'), style: 'cancel' },
      {
        text: t('Delete'),
        style: 'destructive',
        onPress: async () => {
          if (router.canGoBack()) router.back();
          await deleteRecipe(db, recipe.id);
        },
      },
    ]);
  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: pageTop,
          paddingHorizontal: space.gutter,
          paddingBottom: insets.bottom + 32,
          gap: 20,
        }}
      >
        <View style={{ gap: 6 }}>
          {credit ? <Text style={type.source}>{credit}</Text> : null}
          <Display size={32}>
            {head}
            <Italic>{tail}</Italic>
          </Display>
        </View>
        <View style={styles.removedNote}>
          <Line style={type.bodyMedium}>{t('Removed at the creator’s request')}</Line>
          <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
            {t(
              'The creator asked us to take this recipe down, so its ingredients, steps and photo are no longer in Dinner Shelf. You can still find it in their original post.',
            )}
          </Text>
        </View>
        {recipe.source.url ? (
          <PrimaryButton label={t('Open the original post')} onPress={() => Linking.openURL(recipe.source.url!)} />
        ) : null}
        <SecondaryButton label={t('Delete from Library')} onPress={remove} />
      </ScrollView>
      <PageBar label={t('Back to library')} />
    </View>
  );
}

function Stat({ value, label, last }: { value: string; label: string; last?: boolean }) {
  return (
    <View style={[styles.stat, !last && { borderRightWidth: 1, borderRightColor: color.border }]}>
      <Line style={styles.statValue}>{value}</Line>
      <Line style={[type.small, { fontSize: 11 }]}>{label}</Line>
    </View>
  );
}

function Ingredients({
  recipe,
  servings,
  onServings,
  units,
}: {
  recipe: Recipe;
  servings: number;
  onServings: (n: number) => void;
  units?: UnitSystem;
}) {
  return (
    <View>
      <View style={styles.servRow}>
        <View style={{ gap: 1, flex: 1 }}>
          <Line style={type.bodyMedium}>{t('Servings')}</Line>
          <Line style={type.small}>
            {servings === recipe.servings
              ? t('As in the original recipe')
              : t('Scaled from {n} · nutrition stays per serving', { n: recipe.servings })}
          </Line>
        </View>
        <View style={styles.stepper}>
          <StepperButton label="−" a11y={t('Fewer servings')} onPress={() => onServings(Math.max(1, servings - 1))} />
          <Text accessibilityLiveRegion="polite" style={styles.stepperValue}>
            {servings}
          </Text>
          <StepperButton label="+" a11y={t('More servings')} onPress={() => onServings(Math.min(24, servings + 1))} />
        </View>
      </View>
      {recipe.ingredients.map((ing, i) => (
        <View key={`${ing.name}-${i}`} style={styles.line}>
          <Text style={[type.body, { flex: 1 }]}>{ing.name}</Text>
          <Line style={[type.body, { color: color.muted }]}>
            {ingredientAmount(ing, recipe.servings, servings, units)}
          </Line>
        </View>
      ))}
    </View>
  );
}

function StepperButton({ label, a11y, onPress }: { label: string; a11y: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={styles.stepperBtn}>
      <Line style={{ fontFamily: font.body, fontSize: 20, color: color.ink }}>{label}</Line>
    </Pressable>
  );
}

function Method({ recipe, onCook, units }: { recipe: Recipe; onCook?: () => void; units?: UnitSystem }) {
  return (
    <View style={{ gap: 14 }}>
      {onCook && recipe.steps.length > 0 && (
        <Pressable accessibilityRole="button" onPress={onCook} style={styles.cookCard}>
          <View style={styles.cookPlay}>
            <Play size={12} color={color.onInk} />
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Line style={[type.bodyMedium, { fontSize: 14 }]}>{t('Cook step by step')}</Line>
            <Line style={type.small}>{t('Big text, built-in timers, screen stays on')}</Line>
          </View>
          <ChevronRight size={16} />
        </Pressable>
      )}
      {recipe.steps.map((s, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 14 }}>
          <Text style={styles.stepNum}>{i + 1}</Text>
          <Text style={[type.body, { flex: 1, lineHeight: 22 }]}>
            {units ? convertTemperatures(s.text, units) : s.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

function NutritionPanel({ nutrition: n }: { nutrition: Nutrition | null }) {
  if (!n) return <Line style={type.small}>{t('No nutrition for this recipe yet.')}</Line>;
  // Share of calories by macro: 4 kcal/g protein and carbs, 9 kcal/g fat.
  const p = n.protein * 4;
  const c = n.carbs * 4;
  const f = n.fat * 9;
  const total = p + c + f || 1;
  const pct = (x: number) => Math.round((x / total) * 100);
  const rows: [string, string][] = [
    [t('Calories'), t('{n} kcal', { n: num(Math.round(n.kcal)) })],
    [t('Protein'), t('{n} g', { n: Math.round(n.protein) })],
    [t('Carbohydrates'), t('{n} g', { n: Math.round(n.carbs) })],
    [t('Fat'), t('{n} g', { n: Math.round(n.fat) })],
  ];
  if (n.fiber !== null) rows.push([t('Fiber'), t('{n} g', { n: Math.round(n.fiber) })]);
  if (n.sodium !== null) rows.push([t('Sodium'), t('{n} mg', { n: Math.round(n.sodium) })]);
  const macros: [string, number, string][] = [
    [t('Protein'), p, color.ink],
    [t('Carbs'), c, '#C98F6B'],
    [t('Fat'), f, '#D8B79A'],
  ];
  return (
    <View>
      <View style={{ gap: 8, paddingBottom: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Line style={type.small}>{t('Per serving')}</Line>
          <Line style={type.small}>{t('Calories by macro')}</Line>
        </View>
        <View style={styles.macroBar}>
          {macros.map(([, v, bg], i) => (
            <View key={i} style={{ flex: Math.max(v, 0.01), backgroundColor: bg }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 16 }}>
          {macros.map(([name, v, bg], i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: bg }} />
              <Line style={[type.small, { color: color.ink }]}>{t('{name} {n}%', { name, n: pct(v) })}</Line>
            </View>
          ))}
        </View>
      </View>
      {rows.map(([k, v], i) => (
        <View key={i} style={styles.line}>
          <Line style={type.body}>{k}</Line>
          <Text style={type.bodyMedium}>{v}</Text>
        </View>
      ))}
      <CalorieNote where="recipe" style={{ paddingTop: 10 }} />
    </View>
  );
}

function SourceCard({ recipe }: { recipe: Recipe }) {
  const url = recipe.source.url!;
  const isVideo = ['tiktok', 'instagram', 'youtube'].includes(recipe.source.platform);
  return (
    <View style={styles.source}>
      <RecipeArt imageUri={recipe.imageUri} tone={recipe.tone} style={styles.sourceThumb}>
        <Play size={14} color={color.onInk} />
      </RecipeArt>
      <View style={{ flex: 1, gap: 2 }}>
        <Line style={type.source}>{isVideo ? t('Original video') : t('Original recipe')}</Line>
        <Text style={type.bodyMedium} numberOfLines={1}>
          {recipe.source.author
            ? t('{author} on {source}', { author: recipe.source.author, source: sourceLabel(recipe) })
            : sourceLabel(recipe)}
        </Text>
      </View>
      <Pressable accessibilityRole="link" onPress={() => Linking.openURL(url)} hitSlop={8}>
        <Line style={type.link}>{isVideo ? t('Watch') : t('Open')}</Line>
      </Pressable>
    </View>
  );
}

/** The creator's page the recipe was read from, under a video: their site gets the visit. */
function FullRecipeLink({ url }: { url: string }) {
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    // shown as is
  }
  return (
    <Pressable accessibilityRole="link" onPress={() => Linking.openURL(url)} hitSlop={6} style={styles.fullRecipe}>
      <Line style={[type.body, { flex: 1, fontSize: 14 }]}>
        {rich(t('Full recipe on *{host}*', { host }), (s) => (
          <Line style={{ fontFamily: font.semibold }}>{s}</Line>
        ))}
      </Line>
      <Line style={type.link}>{t('Open')}</Line>
    </Pressable>
  );
}

function Notes({ recipe }: { recipe: Recipe }) {
  const db = useSQLiteContext();
  const [text, setText] = useState(recipe.notes);
  return (
    <View style={{ gap: 8 }}>
      <Display fit size={22}>
        {rich(t('Your *notes*'), (s) => (
          <Italic>{s}</Italic>
        ))}
      </Display>
      <TextInput
        multiline
        value={text}
        onChangeText={setText}
        onEndEditing={() => text !== recipe.notes && setRecipeNotes(db, recipe.id, text)}
        placeholder={t('Swaps, tweaks, how it turned out…')}
        placeholderTextColor={color.muted}
        accessibilityLabel={t('Your notes')}
        style={styles.notes}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  removedNote: { borderRadius: 20, backgroundColor: color.surface, padding: 16, gap: 6 },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 14,
    paddingHorizontal: space.gutter,
  },
  bottomGlass: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  swapped: {
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 12,
    borderRadius: 18,
    backgroundColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  undo: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.ink,
    justifyContent: 'center',
  },
  toast: {
    position: 'absolute',
    left: space.gutter,
    right: space.gutter,
    zIndex: 2,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    backgroundColor: color.ink,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cookCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 26,
    backgroundColor: color.surface,
  },
  cookPlay: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.tonal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screen: { flex: 1, backgroundColor: color.bg },
  hero: { height: 300 },
  second: { paddingHorizontal: space.gutter, gap: 26 },
  middle: { width: 520, alignSelf: 'center' },
  card: {
    marginTop: -28,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: color.bg,
    paddingTop: 22,
    paddingHorizontal: space.gutter,
    gap: 14,
  },
  stats: { flexDirection: 'row', paddingVertical: 12, borderRadius: 18, backgroundColor: color.surface },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { fontFamily: font.semibold, fontSize: 16, color: color.ink },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 24, borderWidth: 1, borderColor: color.borderSoft },
  tab: { flex: 1, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontFamily: font.medium, fontSize: 14, color: color.muted },
  servRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 6 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 3,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: color.border,
  },
  stepperBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: { minWidth: 28, textAlign: 'center', fontFamily: font.semibold, fontSize: 16, color: color.ink },
  line: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  stepNum: { width: 22, fontFamily: font.displayItalic, fontSize: 22, lineHeight: 24, color: color.accent },
  macroBar: { height: 8, borderRadius: 4, overflow: 'hidden', flexDirection: 'row', gap: 2 },
  source: {
    marginTop: 6,
    padding: 12,
    borderRadius: 22,
    backgroundColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sourceThumb: { width: 56, height: 72, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  fullRecipe: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingTop: 10 },
  notes: {
    minHeight: 72,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    fontFamily: font.body,
    fontSize: 14,
    color: color.ink,
    textAlignVertical: 'top',
  },
});
