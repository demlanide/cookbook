import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { EditDetail } from '@dinnershelf/shared';

import { CollectionsSheet } from '@/components/collections-sheet';
import { DiscoverArt } from '@/components/discover-cards';
import { useDiscoverSave } from '@/components/discover-save';
import { Bookmark, Warning } from '@/components/icons';
import { usePageTop, PageBar } from '@/components/page-bar';
import { Columns } from '@/components/pages';
import { Display, Eyebrow, PrimaryButton, SecondaryButton } from '@/components/ui';
import { addRecipeToCollections, createCollection } from '@/db/repo';
import { t, tn } from '@/i18n';
import { fetchEdit, fetchRecipe, saveFromDiscover, useRemote } from '@/lib/discover';
import { useScreen, useTop } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { track } from '@/lib/events';
import { Line } from '@/components/line';

/** The Edit: a numbered, hand-picked collection from Discover. */
export default function EditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pageTop = usePageTop();
  const edit = useRemote(() => fetchEdit(id), [id]);
  useEffect(() => track('discover_collection_view', { collectionId: id }), [id]);
  if (!edit.data) {
    return (
      <View style={[styles.screen, { paddingTop: pageTop, paddingHorizontal: space.gutter, gap: 20 }]}>
        <PageBar label={t('Back to Discover')} />
        {edit.error && (
          <>
            <Text style={type.body}>{edit.error}</Text>
            <SecondaryButton label={t('Try again')} onPress={edit.reload} />
          </>
        )}
      </View>
    );
  }
  return <EditView edit={edit.data} />;
}

function EditView({ edit }: { edit: EditDetail }) {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const safeTop = useTop();
  const { pages, page } = useScreen();
  const { save, savedId, sheet } = useDiscoverSave();
  const [savingAll, setSavingAll] = useState(false);
  const [allSheet, setAllSheet] = useState(false);
  const unsaved = edit.recipes.filter((r) => !savedId(r));
  // Edits stay whole, but what clashes with the cook's diet or allergies sinks to the end, in its own order.
  const recipes = [...edit.recipes].sort((a, b) => Number(!!a.conflicts?.length) - Number(!!b.conflicts?.length));

  /** Saves every recipe of the Edit not yet in the library. Returns the library ids. */
  const saveAll = async (collectionIds: string[]) => {
    setSavingAll(true);
    try {
      const ids: string[] = [];
      for (const card of edit.recipes) {
        const local = savedId(card);
        ids.push(
          local ?? (await saveFromDiscover(db, await fetchRecipe(card.id), collectionIds, { collectionId: edit.id })),
        );
      }
      return ids;
    } catch {
      Alert.alert(t('Not everything was saved'), t('Check your connection and try again.'));
      return null;
    } finally {
      setSavingAll(false);
    }
  };

  /** Saves the Edit as a collection and opens "Plan from collection" on it. */
  const plan = async () => {
    const collectionId = await createCollection(db, edit.title);
    if (await saveAll([collectionId])) {
      for (const card of edit.recipes) {
        const local = savedId(card);
        if (local) await addRecipeToCollections(db, local, [collectionId]);
      }
      router.push({ pathname: '/meals/plan', params: { collectionId } });
    }
  };

  const arches = (
    <View style={[styles.hero, { paddingTop: insets.top + (insets.top ? 60 : 40) }]}>
      {recipes.slice(0, 3).map((r, i) => (
        <DiscoverArt key={r.id} card={r} style={[styles.arch, { marginTop: [30, 0, 50][i] }]} />
      ))}
    </View>
  );
  const intro = (
    <>
      <View style={{ gap: 6 }}>
        <Line style={type.source}>{t('The Edit · No. {n}', { n: edit.number })}</Line>
        <Display size={36}>{edit.title}</Display>
        <Line style={type.small}>
          {t('Curated by Dinner Shelf')} ·{' '}
          {tn(edit.creatorCount, '{recipes} from {n} creator', '{recipes} from {n} creators', {
            recipes: tn(edit.recipeCount, '{n} recipe', '{n} recipes'),
          })}
        </Line>
      </View>
      {edit.blurb ? <Text style={[type.body, { lineHeight: 22, color: color.body }]}>{edit.blurb}</Text> : null}
    </>
  );
  const buttons = (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <PrimaryButton
        label={
          unsaved.length === 0
            ? t('All {n} saved', { n: edit.recipeCount })
            : savingAll
              ? t('Saving…')
              : t('Save all {n}', { n: edit.recipeCount })
        }
        disabled={unsaved.length === 0 || savingAll}
        onPress={() => setAllSheet(true)}
        style={{ flex: 1, height: 52 }}
      />
      <SecondaryButton
        label={t('Plan a week')}
        onPress={plan}
        disabled={savingAll}
        style={{ flex: 1, borderColor: color.ink, borderWidth: 1.5 }}
      />
    </View>
  );
  const list = (
    <>
      <Columns>
        {recipes.map((r, i) => {
          const saved = !!savedId(r);
          // Edits stay whole; what clashes with the cook's diet or allergies is dimmed and says why.
          const clash = r.conflicts?.length ? r.conflicts.map((c) => t(c)).join(' · ') : null;
          return (
            <View key={r.id} style={styles.row}>
              <Text style={styles.num}>{String(i + 1).padStart(2, '0')}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={clash ? `${r.title}. ${clash}` : undefined}
                onPress={() => router.push(`/discover/${r.id}`)}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
              >
                <DiscoverArt card={r} style={[styles.thumb, clash && { opacity: 0.45 }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.title, clash && { color: color.muted }]} numberOfLines={2}>
                    {r.title}
                  </Text>
                  {clash ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Warning size={12} color={color.accent} />
                      <Text style={[type.small, { color: color.accent, flexShrink: 1 }]} numberOfLines={1}>
                        {clash}
                      </Text>
                    </View>
                  ) : (
                    <Line style={type.small}>
                      {[r.creator, r.kcal !== null ? t('{n} kcal', { n: r.kcal }) : null].filter(Boolean).join(' · ')}
                    </Line>
                  )}
                </View>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  saved ? t('{title} is saved, open it', { title: r.title }) : t('Save {title}', { title: r.title })
                }
                onPress={() => save(r)}
                style={[styles.saveBtn, saved && { backgroundColor: color.tonal, borderColor: color.tonal }]}
              >
                <Bookmark size={14} filled={saved} color={color.ink} />
              </Pressable>
            </View>
          );
        })}
      </Columns>
      <Eyebrow style={{ textAlign: 'center' }}>{t('Every recipe links to its creator')}</Eyebrow>
    </>
  );

  return (
    <View style={styles.screen}>
      {pages ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <ScrollView
            style={{ flexGrow: 0, flexShrink: 0, width: page }}
            contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
          >
            {arches}
            <View style={styles.body}>{intro}</View>
          </ScrollView>
          <ScrollView
            contentContainerStyle={{
              paddingTop: safeTop + 12,
              paddingBottom: insets.bottom + 24,
              paddingHorizontal: space.gutter,
              gap: 16,
            }}
          >
            {buttons}
            {list}
          </ScrollView>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
          {arches}
          <View style={styles.body}>
            {intro}
            {buttons}
            {list}
          </View>
        </ScrollView>
      )}
      <PageBar label={t('Back to Discover')} />
      {sheet}
      <CollectionsSheet
        visible={allSheet}
        onClose={() => setAllSheet(false)}
        recipeTitle={tn(edit.recipeCount, 'All {n} recipes from this Edit', 'All {n} recipes from this Edit')}
        current={[]}
        onSave={async (ids) => {
          await saveAll(ids);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  hero: {
    height: 300,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: space.gutter,
    backgroundColor: color.surface,
    overflow: 'hidden',
  },
  arch: {
    flex: 1,
    height: 260,
    borderTopLeftRadius: 80,
    borderTopRightRadius: 80,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  body: {
    marginTop: -28,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: color.bg,
    paddingTop: 22,
    paddingHorizontal: space.gutter,
    gap: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  num: { width: 24, fontFamily: font.displayItalic, fontSize: 18, color: color.accent },
  thumb: { width: 52, height: 52, borderRadius: 26 },
  title: { fontFamily: font.display, fontSize: 16, lineHeight: 19, color: color.ink },
  saveBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
