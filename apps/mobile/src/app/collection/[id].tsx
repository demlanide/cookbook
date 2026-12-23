import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Recipe } from '@dinnershelf/shared';

import { ChevronRight, Plus } from '@/components/icons';
import { usePageTop, PageBar } from '@/components/page-bar';
import { SystemButton } from '@/components/system-button';
import { RecipeArt } from '@/components/recipe-art';
import { Display, Eyebrow, PrimaryButton, SecondaryButton, Sheet, SwitchRow } from '@/components/ui';
import { deleteCollection, listCollections, listRecipes, renameCollection, setCollectionPinned } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { num, t, tn } from '@/i18n';
import { recipeMeta, sourceLabel } from '@/lib/format';
import { Columns, Pages } from '@/components/pages';
import { color, font, space, type } from '@/theme';
import { Line } from '@/components/line';

type Filter = 'all' | 'quick' | 'light' | 'new';
const FILTERS: [Filter, string, (r: Recipe) => boolean][] = [
  ['all', t('All'), () => true],
  ['quick', t('Under 30 min'), (r) => r.totalMinutes !== null && r.totalMinutes < 30],
  ['light', t('Under 500 kcal'), (r) => r.nutrition !== null && r.nutrition.kcal < 500],
  ['new', t('Not cooked yet'), (r) => r.cookedCount === 0],
];

export default function CollectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const pageTop = usePageTop();
  const collections = useDbQuery(listCollections, []);
  const recipes = useDbQuery(listRecipes, []);
  const [filter, setFilter] = useState<Filter>('all');
  const [more, setMore] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  // Opened once the options sheet is gone; iOS can't show the share sheet over a closing one.
  const shareAfterClose = useRef(false);
  if (!collections || !recipes) return <View style={styles.screen} />;
  const c = collections.find((x) => x.id === id);
  if (!c) return <View style={styles.screen} />;

  const mine = recipes.filter((r) => r.collectionIds.includes(c.id));
  // Only filters that match something here; a filter that emptied out falls back to All.
  const pills = FILTERS.filter(([f, , test]) => f === 'all' || mine.some(test));
  const active = pills.some(([f]) => f === filter) ? filter : 'all';
  const shown = mine.filter(FILTERS.find(([f]) => f === active)![2]);
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const avgMin = avg(mine.flatMap((r) => (r.totalMinutes ? [r.totalMinutes] : [])));
  const avgKcal = avg(mine.flatMap((r) => (r.nutrition ? [r.nutrition.kcal] : [])));
  const cover = mine.find((r) => r.imageUri)?.imageUri ?? null;

  const share = () =>
    Share.share({
      message: [
        `${c.name} · Dinner Shelf`,
        '',
        ...mine.map((r) => `• ${r.title}${r.source.url ? ` — ${r.source.url}` : ''}`),
      ].join('\n'),
    });
  const remove = () =>
    Alert.alert(t('Delete “{name}”?', { name: c.name }), t('Its recipes stay in your Library.'), [
      { text: t('Keep it'), style: 'cancel' },
      {
        text: t('Delete collection'),
        style: 'destructive',
        onPress: async () => {
          setMore(false);
          await deleteCollection(db, c.id);
          router.back();
        },
      },
    ]);

  return (
    <View style={styles.screen}>
      <Pages
        top={pageTop}
        bottom={insets.bottom + 40}
        gap={18}
        left={
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <RecipeArt imageUri={cover} tone={c.tone} style={styles.cover} />
              <View style={{ flex: 1, gap: 4 }}>
                <Eyebrow>{t('Collection')}</Eyebrow>
                <Display size={36}>{c.name}</Display>
                <Line style={type.small}>
                  {[
                    tn(mine.length, '{n} recipe', '{n} recipes'),
                    avgMin ? t('avg {n} min', { n: avgMin }) : null,
                    avgKcal ? t('{n} kcal', { n: num(avgKcal) }) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Line>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton
                label={t('Add recipe')}
                icon={<Plus size={15} color={color.onInk} />}
                onPress={() => router.push({ pathname: '/import', params: { collectionId: c.id } })}
                style={{ flex: 1, height: 52 }}
              />
              <SecondaryButton
                label={t('Plan the week')}
                disabled={mine.length === 0}
                onPress={() => router.push({ pathname: '/meals/plan', params: { collectionId: c.id } })}
                style={{ flex: 1, borderWidth: 1.5, borderColor: color.ink, opacity: mine.length ? 1 : 0.4 }}
              />
            </View>

            {pills.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -space.gutter }}
                contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 8 }}
              >
                {pills.map(([f, label]) => {
                  const on = f === active;
                  return (
                    <Pressable
                      key={f}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => setFilter(f)}
                      style={[styles.chip, on && styles.chipOn]}
                    >
                      <Line style={[styles.chipText, on && { color: color.onTonal }]}>
                        {f === 'all' ? t('All {n}', { n: mine.length }) : label}
                      </Line>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </>
        }
        right={
          <>
            <Columns>
              {shown.map((r) => (
                <Pressable
                  key={r.id}
                  accessibilityRole="button"
                  onPress={() => router.push(`/recipe/${r.id}`)}
                  style={styles.row}
                >
                  <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.rowThumb} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Line style={type.source}>{sourceLabel(r)}</Line>
                    <Text style={styles.rowTitle} numberOfLines={2}>
                      {r.title}
                    </Text>
                    <Line style={type.small}>
                      {[recipeMeta(r), r.cookedCount > 0 ? t('Cooked') : null].filter(Boolean).join(' · ')}
                    </Line>
                  </View>
                  <ChevronRight size={16} color={color.borderStrong} />
                </Pressable>
              ))}
              {mine.length === 0 && (
                <Text style={[type.body, { color: color.muted, lineHeight: 22 }]}>
                  {t(
                    'Nothing here yet. Add a recipe from a link, or save one to “{name}” from any recipe’s bookmark.',
                    {
                      name: c.name,
                    },
                  )}
                </Text>
              )}
              {mine.length > 0 && shown.length === 0 && (
                <Line style={type.small}>{t('No recipes match this filter.')}</Line>
              )}
            </Columns>
          </>
        }
      />
      <PageBar
        right={
          <>
            <SystemButton kind="share" label={t('Share collection')} onPress={share} />
            <SystemButton kind="more" label={t('More options')} onPress={() => setMore(true)} />
          </>
        }
      />

      <Sheet
        visible={more}
        onClose={() => setMore(false)}
        afterClose={() => {
          if (!shareAfterClose.current) return;
          shareAfterClose.current = false;
          share();
        }}
        label={t('Collection options')}
      >
        <Text style={{ fontFamily: font.display, fontSize: 24, color: color.ink }}>{c.name}</Text>
        {renaming !== null ? (
          <View style={{ gap: 10 }}>
            <TextInput
              value={renaming}
              onChangeText={setRenaming}
              autoFocus
              accessibilityLabel={t('Collection name')}
              style={styles.input}
              returnKeyType="done"
              onSubmitEditing={async () => {
                if (renaming.trim()) await renameCollection(db, c.id, renaming);
                setRenaming(null);
              }}
            />
            <PrimaryButton
              label={t('Save name')}
              onPress={async () => {
                if (renaming.trim()) await renameCollection(db, c.id, renaming);
                setRenaming(null);
              }}
            />
          </View>
        ) : (
          <View>
            <SheetRow label={t('Edit name')} onPress={() => setRenaming(c.name)} />
            <SheetRow
              label={t('Share collection')}
              onPress={() => {
                shareAfterClose.current = true;
                setMore(false);
              }}
            />
            <View style={styles.sheetRow}>
              <SwitchRow
                title={t('Pin to Library')}
                value={c.pinned}
                onChange={(v) => setCollectionPinned(db, c.id, v)}
              />
            </View>
            <SheetRow label={t('Delete collection')} danger onPress={remove} />
          </View>
        )}
        <SecondaryButton
          label={t('Cancel')}
          onPress={() => {
            setRenaming(null);
            setMore(false);
          }}
        />
      </Sheet>
    </View>
  );
}

function SheetRow({ label, danger, onPress }: { label: string; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.sheetRow}>
      <Line style={[type.bodyMedium, danger && { color: color.accent }]}>{label}</Line>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  cover: {
    width: 88,
    height: 112,
    borderTopLeftRadius: 44,
    borderTopRightRadius: 44,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    overflow: 'hidden',
  },
  chip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: color.tonal, borderColor: color.tonal },
  chipText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  rowThumb: { width: 64, height: 64, borderRadius: 32, overflow: 'hidden' },
  rowTitle: { fontFamily: font.display, fontSize: 18, lineHeight: 21, color: color.ink },
  sheetRow: { minHeight: 56, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: color.line },
  input: {
    height: 50,
    paddingHorizontal: 18,
    borderRadius: 25,
    borderWidth: 1.5,
    borderColor: color.ink,
    backgroundColor: color.surface,
    fontFamily: font.body,
    fontSize: 16,
    color: color.ink,
  },
});
