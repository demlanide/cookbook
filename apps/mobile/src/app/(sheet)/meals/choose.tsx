import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, View, type ScrollView } from 'react-native';

import { parseDay } from '@dinnershelf/shared';

import { Check } from '@/components/icons';
import { DockSearch, ModalBar, ModalDock, ModalScroll, SCROLL_TOP, closeModal } from '@/components/modal';
import { RecipeArt } from '@/components/recipe-art';
import { Display, Italic } from '@/components/ui';
import { listCollections, listRecipes } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { capital, commas, date, gap, rich, t } from '@/i18n';
import { fetchList, useRemote } from '@/lib/discover';
import { norm, searchText } from '@/lib/library-search';
import { SLOT_INLINE, currentChoice, fromDiscover, fromLibrary, type PlanItem } from '@/lib/plan-choice';
import { useKeyboardOverlap } from '@/lib/use-keyboard';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

/**
 * Pick the recipe for one meal of the plan; ones already in the week say on which day. The search looks
 * past the meal and the chosen source: through the whole library first, then all of Discover.
 */
export default function ChooseRecipeScreen() {
  const [choice] = useState(currentChoice);
  const recipes = useDbQuery(async (d) => (await listRecipes(d)).filter((r) => !r.removedAt), []);
  const collections = useDbQuery(listCollections, []);
  const [query, setQuery] = useState('');
  const [dock, setDock] = useState(90);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const root = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useKeyboardOverlap(root);

  const q = query.trim();
  // Discover is asked once the typing pauses; the library answers at once.
  const [asked, setAsked] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setAsked(q), q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [q]);
  const remote = useRemote(
    async () => ({ q: asked, items: asked ? (await fetchList({ q: asked, limit: 100 })).items.map(fromDiscover) : [] }),
    [asked],
  );
  const found = useMemo(() => {
    if (!recipes || !collections) return [];
    const own = searchText(recipes, collections, q).map(fromLibrary);
    const urls = new Set(recipes.map((r) => r.source.url));
    const words = norm(q).split(' ').filter(Boolean);
    const inTitle = (i: PlanItem) => words.filter((w) => norm(i.title).includes(w)).length;
    // Like the library: matches in the title first, then the most popular.
    const others = (remote.data?.q === q ? remote.data.items : [])
      .filter((i) => !urls.has(i.url))
      .sort((a, b) => inTitle(b) - inTitle(a));
    return [...own, ...others];
  }, [recipes, collections, q, remote.data]);

  // Opened from a link there is no meal to choose for.
  useEffect(() => {
    if (!choice) closeModal();
  }, [choice]);
  if (!choice)
    return (
      <View style={styles.screen}>
        <ModalBar />
      </View>
    );

  const items = q ? found : choice.items;
  const answered = asked === q && remote.data?.q === q;
  const failed = !!q && !answered && asked === q && !!remote.error;
  return (
    <View ref={root} style={styles.screen}>
      <ModalBar />
      <ModalScroll ref={list} under={dock} keyboardDismissMode="on-drag" contentContainerStyle={{ gap: 0 }}>
        <Display fit size={36}>
          {rich(
            capital(
              t('{day} *{meal}*', {
                day: date(parseDay(choice.day), { weekday: 'long' }),
                meal: SLOT_INLINE[choice.slot],
              }),
            ),
            (s) => (
              <Italic>{s}</Italic>
            ),
          )}
        </Display>
        <View style={{ height: 10 }} />
        {items.map((i) => {
          const on = i.key === choice.current;
          const used = on ? [] : (choice.used[i.key] ?? []);
          return (
            <Pressable
              key={i.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => {
                choice.onPick(i);
                closeModal();
              }}
              style={styles.row}
            >
              <RecipeArt imageUri={i.imageUri} tone={i.tone} style={styles.thumb} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={styles.title} numberOfLines={1}>
                  {i.title}
                </Text>
                <Text style={type.small} numberOfLines={1}>
                  {[
                    i.recipe ? t('In your library') : t('Discover'),
                    i.meta,
                    used.length ? t('also on {days}', { days: commas(used) }) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              {on && <Check size={16} />}
            </Pressable>
          );
        })}
        {failed ? (
          <Text style={styles.note}>
            {remote.error}
            {gap}
            <Text accessibilityRole="button" style={type.link} onPress={remote.reload}>
              {t('Try again')}
            </Text>
          </Text>
        ) : q && !answered ? (
          <Line style={styles.note}>{t('Searching Discover…')}</Line>
        ) : (
          items.length === 0 && (
            <Text style={styles.note}>
              {q
                ? t('No recipe matches that.')
                : t('No recipes for this meal here. Search all recipes, or try another source under “Recipes from”.')}
            </Text>
          )
        )}
      </ModalScroll>
      <ModalDock keyboard={keyboard} onHeight={setDock}>
        <DockSearch
          value={query}
          onChange={(text) => {
            setQuery(text);
            list.current?.scrollTo({ y: SCROLL_TOP, animated: false });
          }}
          placeholder={t('Search all recipes')}
        />
      </ModalDock>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  thumb: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden' },
  title: { fontFamily: font.display, fontSize: 16, lineHeight: 20, color: color.ink },
  note: { ...type.small, fontSize: 14, lineHeight: 20, paddingVertical: 12 },
});
