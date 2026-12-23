import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  conflictSummary,
  convertTemperatures,
  findConflicts,
  ingredientAmount,
  type Ingredient,
  type Nutrition,
  type Recipe,
  type Step,
  type UnitSystem,
} from '@dinnershelf/shared';

import { useAiConsent } from '@/components/ai-consent';
import { CollectionsSheet } from '@/components/collections-sheet';
import { DietWarning } from '@/components/diet-warning';
import { Basket, Bookmark, Check, ChevronLeft, ChevronRight, More, Play } from '@/components/icons';
import { CalorieNote } from '@/components/calorie-note';
import { LimitSheet } from '@/components/limit-sheet';
import { RecipeActionsSheet } from '@/components/recipe-actions-sheet';
import { RecipeArt } from '@/components/recipe-art';
import { CircleButton, Display, Italic, PrimaryButton, SecondaryButton } from '@/components/ui';
import { addRecipeToGroceries } from '@/db/groceries';
import { deleteRecipe, getRecipe, listCollections, setRecipeNotes, updateRecipe } from '@/db/repo';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { OfflineError, swapIngredients } from '@/lib/api';
import { sourceLabel, splitTitle } from '@/lib/format';
import { useCompact } from '@/lib/screen';
import { color, font, space, type } from '@/theme';

type Tab = 'ing' | 'steps' | 'nut';
const TABS: [Tab, string][] = [
  ['ing', 'Ingredients'],
  ['steps', 'Method'],
  ['nut', 'Nutrition'],
];

export default function RecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const compact = useCompact();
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
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  const [tab, setTab] = useState<Tab>('ing');
  const [servings, setServings] = useState<number | null>(null);
  const [sheet, setSheet] = useState<'collections' | 'actions' | null>(null);

  if (!recipe) return <View style={styles.screen} />;
  if (recipe.removedAt) return <RemovedRecipe recipe={recipe} />;

  const serv = servings ?? recipe.servings;
  const startCooking = () =>
    router.push({ pathname: '/recipe/[id]/cook', params: { id: recipe.id, servings: String(serv) } });
  const inCollections = collections.filter((c) => recipe.collectionIds.includes(c.id)).map((c) => c.name);
  const [head, tail] = splitTitle(recipe.title);
  const eyebrow = [
    ...new Set([sourceLabel(recipe), recipe.source.author]),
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
      setSwapped({ summary: res.summary || 'Swapped', before });
    } catch (err) {
      setToast(
        err instanceof OfflineError ? 'Can’t reach Dinner Shelf to find a swap' : 'Couldn’t find a swap. Try again.',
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
  const stillHas = conflicts.map((c) => c.label.toLowerCase());
  const toGroceries = async () => {
    await addRecipeToGroceries(db, recipe, serv);
    setToast(`${recipe.ingredients.length} ingredients for ${serv} added to Groceries`);
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}>
        <RecipeArt imageUri={recipe.imageUri} tone={recipe.tone} style={[styles.hero, compact && { height: 220 }]}>
          <View style={[styles.heroBar, { top: insets.top + 8 }]}>
            <CircleButton bare onPress={() => router.back()} accessibilityLabel="Back to library">
              <ChevronLeft />
            </CircleButton>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <CircleButton
                filled
                onPress={() => setSheet('collections')}
                accessibilityLabel={`Saved to ${inCollections.join(', ') || 'Library'}, change collections`}
              >
                <Bookmark filled color={color.onTonal} />
              </CircleButton>
              <CircleButton bare onPress={() => setSheet('actions')} accessibilityLabel="More: cooked, delete">
                <More />
              </CircleButton>
            </View>
          </View>
        </RecipeArt>

        <View style={styles.card}>
          <View style={{ gap: 6 }}>
            <Text style={type.source}>{eyebrow}</Text>
            <Display size={32}>
              {head}
              <Italic>{tail}</Italic>
            </Display>
          </View>

          <View style={styles.stats}>
            <Stat value={recipe.totalMinutes ? String(recipe.totalMinutes) : '–'} label="min" />
            <Stat value={String(serv)} label="servings" />
            <Stat value={recipe.nutrition ? String(Math.round(recipe.nutrition.kcal)) : '–'} label="kcal" />
            <Stat value={recipe.nutrition ? `${Math.round(recipe.nutrition.protein)} g` : '–'} label="protein" last />
          </View>

          {warning && (!swapped || stillHas.length > 0) && (
            <DietWarning
              title={warning.title}
              detail={warning.detail}
              action={swapping ? 'Finding…' : 'Swap'}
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
                  Saved to your copy.{stillHas.length ? ` Still has ${stillHas.join(' and ')}.` : ''}
                </Text>
              </View>
              <Pressable accessibilityRole="button" onPress={undoSwap} style={styles.undo}>
                <Text style={{ fontFamily: font.medium, fontSize: 13, color: color.ink }}>Undo</Text>
              </Pressable>
            </View>
          )}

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
                  <Text style={[styles.tabLabel, on && { color: color.onTonal }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>

          {tab === 'ing' && (
            <Ingredients
              recipe={recipe}
              servings={serv}
              onServings={setServings}
              units={settings?.units ?? undefined}
            />
          )}
          {tab === 'steps' && <Method recipe={recipe} onCook={startCooking} units={settings?.units ?? undefined} />}
          {tab === 'nut' && <NutritionPanel nutrition={recipe.nutrition} />}

          {recipe.source.url && <SourceCard recipe={recipe} />}
          {recipe.source.recipeUrl && <FullRecipeLink url={recipe.source.recipeUrl} />}
          <Notes recipe={recipe} />
        </View>
      </ScrollView>

      {toast && (
        <Pressable
          accessibilityRole="button"
          accessibilityLiveRegion="polite"
          onPress={() => {
            setToast(null);
            router.navigate('/groceries');
          }}
          style={[styles.toast, { bottom: barHeight + 10 }]}
        >
          <Text style={[type.body, { color: color.onInk, flex: 1, fontSize: 14 }]}>{toast}</Text>
          <Text style={[type.link, { color: color.onInk }]}>View</Text>
        </Pressable>
      )}
      <View
        onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
        style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 20) + 8 }]}
      >
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add ingredients to grocery list"
            onPress={toGroceries}
            style={styles.basketBtn}
          >
            <Basket size={20} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({ pathname: '/meals/add', params: { recipeId: recipe.id, servings: String(serv) } })
            }
            style={styles.mealsBtn}
          >
            <Text style={styles.mealsBtnText}>Add to Meals</Text>
          </Pressable>
          {recipe.steps.length > 0 && (
            <PrimaryButton
              label="Start cooking"
              icon={<Play size={13} color={color.onInk} />}
              onPress={startCooking}
              style={{ flex: 1.2, paddingHorizontal: 12 }}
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
  const [head, tail] = splitTitle(recipe.title);
  const credit = [...new Set([sourceLabel(recipe), recipe.source.author])].filter(Boolean).join(' · ');
  const remove = () =>
    Alert.alert('Delete from Library?', undefined, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (router.canGoBack()) router.back();
          await deleteRecipe(db, recipe.id);
        },
      },
    ]);
  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <View style={{ paddingHorizontal: space.gutter }}>
        <CircleButton onPress={() => router.back()} accessibilityLabel="Back to library">
          <ChevronLeft />
        </CircleButton>
      </View>
      <ScrollView contentContainerStyle={{ padding: space.gutter, paddingBottom: insets.bottom + 32, gap: 20 }}>
        <View style={{ gap: 6 }}>
          {credit ? <Text style={type.source}>{credit}</Text> : null}
          <Display size={32}>
            {head}
            <Italic>{tail}</Italic>
          </Display>
        </View>
        <View style={styles.removedNote}>
          <Text style={type.bodyMedium}>Removed at the creator’s request</Text>
          <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
            The creator asked us to take this recipe down, so its ingredients, steps and photo are no longer in Dinner
            Shelf. You can still find it in their original post.
          </Text>
        </View>
        {recipe.source.url ? (
          <PrimaryButton label="Open the original post" onPress={() => Linking.openURL(recipe.source.url!)} />
        ) : null}
        <SecondaryButton label="Delete from Library" onPress={remove} />
      </ScrollView>
    </View>
  );
}

function Stat({ value, label, last }: { value: string; label: string; last?: boolean }) {
  return (
    <View style={[styles.stat, !last && { borderRightWidth: 1, borderRightColor: color.border }]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={[type.small, { fontSize: 11 }]}>{label}</Text>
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
          <Text style={type.bodyMedium}>Servings</Text>
          <Text style={type.small}>
            {servings === recipe.servings
              ? 'As in the original recipe'
              : `Scaled from ${recipe.servings} · nutrition stays per serving`}
          </Text>
        </View>
        <View style={styles.stepper}>
          <StepperButton label="−" a11y="Fewer servings" onPress={() => onServings(Math.max(1, servings - 1))} />
          <Text accessibilityLiveRegion="polite" style={styles.stepperValue}>
            {servings}
          </Text>
          <StepperButton label="+" a11y="More servings" onPress={() => onServings(Math.min(24, servings + 1))} />
        </View>
      </View>
      {recipe.ingredients.map((ing, i) => (
        <View key={`${ing.name}-${i}`} style={styles.line}>
          <Text style={[type.body, { flex: 1 }]}>{ing.name}</Text>
          <Text style={[type.body, { color: color.muted }]}>
            {ingredientAmount(ing, recipe.servings, servings, units)}
          </Text>
        </View>
      ))}
    </View>
  );
}

function StepperButton({ label, a11y, onPress }: { label: string; a11y: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={styles.stepperBtn}>
      <Text style={{ fontFamily: font.body, fontSize: 20, color: color.ink }}>{label}</Text>
    </Pressable>
  );
}

function Method({ recipe, onCook, units }: { recipe: Recipe; onCook: () => void; units?: UnitSystem }) {
  return (
    <View style={{ gap: 14 }}>
      {recipe.steps.length > 0 && (
        <Pressable accessibilityRole="button" onPress={onCook} style={styles.cookCard}>
          <View style={styles.cookPlay}>
            <Play size={12} color={color.onInk} />
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={[type.bodyMedium, { fontSize: 14 }]}>Cook step by step</Text>
            <Text style={type.small}>Big text, built-in timers, screen stays on</Text>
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
  if (!n) return <Text style={type.small}>No nutrition for this recipe yet.</Text>;
  // Share of calories by macro: 4 kcal/g protein and carbs, 9 kcal/g fat.
  const p = n.protein * 4;
  const c = n.carbs * 4;
  const f = n.fat * 9;
  const total = p + c + f || 1;
  const pct = (x: number) => Math.round((x / total) * 100);
  const rows: [string, string][] = [
    ['Calories', `${Math.round(n.kcal)} kcal`],
    ['Protein', `${Math.round(n.protein)} g`],
    ['Carbohydrates', `${Math.round(n.carbs)} g`],
    ['Fat', `${Math.round(n.fat)} g`],
  ];
  if (n.fiber !== null) rows.push(['Fiber', `${Math.round(n.fiber)} g`]);
  if (n.sodium !== null) rows.push(['Sodium', `${Math.round(n.sodium)} mg`]);
  const macros: [string, number, string][] = [
    ['Protein', p, color.ink],
    ['Carbs', c, '#C98F6B'],
    ['Fat', f, '#D8B79A'],
  ];
  return (
    <View>
      <View style={{ gap: 8, paddingBottom: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={type.small}>Per serving</Text>
          <Text style={type.small}>Calories by macro</Text>
        </View>
        <View style={styles.macroBar}>
          {macros.map(([k, v, bg]) => (
            <View key={k} style={{ flex: Math.max(v, 0.01), backgroundColor: bg }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 16 }}>
          {macros.map(([k, v, bg]) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: bg }} />
              <Text style={[type.small, { color: color.ink }]}>
                {k} {pct(v)}%
              </Text>
            </View>
          ))}
        </View>
      </View>
      {rows.map(([k, v]) => (
        <View key={k} style={styles.line}>
          <Text style={type.body}>{k}</Text>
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
        <Text style={type.source}>{isVideo ? 'Original video' : 'Original recipe'}</Text>
        <Text style={type.bodyMedium} numberOfLines={1}>
          {recipe.source.author ? `${recipe.source.author} on ${sourceLabel(recipe)}` : sourceLabel(recipe)}
        </Text>
      </View>
      <Pressable accessibilityRole="link" onPress={() => Linking.openURL(url)} hitSlop={8}>
        <Text style={type.link}>{isVideo ? 'Watch' : 'Open'}</Text>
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
      <Text style={[type.body, { flex: 1, fontSize: 14 }]} numberOfLines={1}>
        Full recipe on <Text style={{ fontFamily: font.semibold }}>{host}</Text>
      </Text>
      <Text style={type.link}>Open</Text>
    </Pressable>
  );
}

function Notes({ recipe }: { recipe: Recipe }) {
  const db = useSQLiteContext();
  const [text, setText] = useState(recipe.notes);
  return (
    <View style={{ gap: 8 }}>
      <Display size={22}>
        Your <Italic>notes</Italic>
      </Display>
      <TextInput
        multiline
        value={text}
        onChangeText={setText}
        onEndEditing={() => text !== recipe.notes && setRecipeNotes(db, recipe.id, text)}
        placeholder="Swaps, tweaks, how it turned out…"
        placeholderTextColor={color.muted}
        accessibilityLabel="Your notes"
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
    backgroundColor: color.bg,
    borderTopWidth: 1,
    borderTopColor: color.line,
  },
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
  basketBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealsBtn: {
    flex: 1,
    height: 56,
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealsBtnText: { fontFamily: font.medium, fontSize: 15, color: color.ink },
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
  heroBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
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
