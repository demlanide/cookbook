import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CATEGORY_LABEL, visibleCategories, type DiscoverCreator } from '@dinnershelf/shared';

import { DiscoverArt, Grid, TrendingCard } from '@/components/discover-cards';
import { useDiscoverSave } from '@/components/discover-save';
import { Pages } from '@/components/pages';
import { useTabClearance } from '@/components/tab-bar';
import { TabHeader } from '@/components/tab-header';
import { CreatorAvatar } from '@/components/creator-avatar';
import { Display, Italic, PrimaryButton, SecondaryButton } from '@/components/ui';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { rich, t, tn } from '@/i18n';
import { fetchHome, setFollow, useRemote } from '@/lib/discover';
import { views } from '@/lib/format';
import { useScreen } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from '@/components/line';

export default function DiscoverScreen() {
  const insets = useSafeAreaInsets();
  const settings = useDbQuery(getSettings, []);
  const signedIn = !!settings?.account;
  const home = useRemote(fetchHome, [signedIn]);
  const clearance = useTabClearance();
  const { page, pages, broad } = useScreen();
  // One Edit fills the row (two on a broad page); the next one peeks in so the row reads as swipeable.
  const rowWidth = page - space.gutter * 2 - ((home.data?.edits.length ?? 0) > 1 ? 36 : 0);
  const editWidth = broad ? (rowWidth - 12) / 2 : rowWidth;
  const { save, savedId, sheet } = useDiscoverSave();
  const [follows, setFollows] = useState<Record<string, boolean>>({});

  // Fresh numbers each time the tab comes back into view.
  const { reload } = home;
  useFocusEffect(useCallback(() => reload(), [reload]));

  const data = home.data;
  const isFollowing = (c: DiscoverCreator) => follows[c.key] ?? c.following;
  const toggleFollow = async (c: DiscoverCreator) => {
    if (!signedIn) {
      return Alert.alert(
        t('Sign in to follow creators'),
        t('Following needs an account, so it works on all your devices.'),
        [
          { text: t('Not now'), style: 'cancel' },
          { text: t('Sign in'), onPress: () => router.push('/profile') },
        ],
      );
    }
    const on = !isFollowing(c);
    setFollows((f) => ({ ...f, [c.key]: on }));
    if (!(await setFollow(c.key, on))) setFollows((f) => ({ ...f, [c.key]: !on }));
  };

  const creators = data && data.creators.length > 0 && (
    <View style={{ gap: 12 }}>
      <Display fit size={26}>
        {rich(t('Creators *to follow*'), (s) => (
          <Italic>{s}</Italic>
        ))}
      </Display>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -space.gutter }}
        contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 12 }}
      >
        {data.creators.map((c) => {
          const on = isFollowing(c);
          return (
            <View key={c.key} style={{ width: 86, alignItems: 'center', gap: 6 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${c.handle}, ${tn(c.recipeCount, '{n} recipe', '{n} recipes')}`}
                onPress={() => router.push({ pathname: '/discover/list', params: { creator: c.key, title: c.handle } })}
                style={{ alignItems: 'center', gap: 6 }}
              >
                <CreatorAvatar platform={c.platform} handle={c.handle} size={64} />
                <Text style={styles.handle} numberOfLines={1}>
                  {c.handle}
                </Text>
                <Line style={[type.small, { fontSize: 11 }]}>{tn(c.recipeCount, '{n} recipe', '{n} recipes')}</Line>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={
                  on ? t('Following {name}', { name: c.handle }) : t('Follow {name}', { name: c.handle })
                }
                onPress={() => toggleFollow(c)}
                style={[styles.follow, on && { backgroundColor: color.tonal }]}
              >
                <Line style={[styles.followText, on && { color: color.onTonal }]}>
                  {on ? t('Following') : t('Follow')}
                </Line>
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <View style={styles.screen}>
      <Pages
        top={insets.top + 12}
        bottom={clearance}
        gap={18}
        left={
          <>
            <TabHeader
              eyebrow={data?.edits.length ? t('Curated weekly') : t('What people are saving')}
              title={t('Discover')}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -space.gutter }}
              contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 8 }}
            >
              {(data ? visibleCategories(data.categoryCounts) : []).map((c) => (
                <Pressable
                  key={c}
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/discover/list', params: { category: c } })}
                  style={styles.cat}
                >
                  <Line style={styles.catText}>{t(CATEGORY_LABEL[c])}</Line>
                </Pressable>
              ))}
            </ScrollView>

            {!data && home.error && (
              <View style={styles.notice}>
                <Text style={[type.body, { textAlign: 'center' }]}>{home.error}</Text>
                <SecondaryButton label={t('Try again')} onPress={home.reload} style={{ alignSelf: 'stretch' }} />
              </View>
            )}

            {data && data.trending.length === 0 && (
              <View style={styles.notice}>
                <Display size={26} style={{ textAlign: 'center' }} fit>
                  {rich(t('Fills up *as people save*'), (s) => (
                    <Italic>{s}</Italic>
                  ))}
                </Display>
                <Text style={[type.small, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>
                  {t(
                    'Recipes saved from TikTok, Instagram, YouTube and the web show up here, credited to their creator.',
                  )}
                </Text>
                <PrimaryButton
                  label={t('Import a recipe')}
                  onPress={() => router.push('/import')}
                  style={{ alignSelf: 'stretch', height: 52 }}
                />
              </View>
            )}

            {data && data.edits.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                snapToInterval={editWidth + 12}
                snapToAlignment="start"
                style={{ marginHorizontal: -space.gutter }}
                contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 12 }}
              >
                {data.edits.map((e) => (
                  <Pressable
                    key={e.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${e.title}, ${tn(e.recipeCount, '{n} recipe', '{n} recipes')}`}
                    onPress={() => router.push(`/discover/edit/${e.id}`)}
                    style={[styles.editHero, { width: editWidth }]}
                  >
                    <View style={{ flex: 1, justifyContent: 'space-between', paddingVertical: 4, paddingLeft: 4 }}>
                      <Line style={type.source}>{t('The Edit · No. {n}', { n: e.number })}</Line>
                      <View style={{ gap: 8 }}>
                        <Display size={editTitleSize(e.title, editWidth - 14 * 3 - 130 - 4)}>{e.title}</Display>
                        <Line style={type.small}>
                          {tn(e.recipeCount, '{n} recipe', '{n} recipes')} ·{' '}
                          {tn(e.creatorCount, '{n} creator', '{n} creators')}
                        </Line>
                      </View>
                    </View>
                    <DiscoverArt card={{ id: e.id, imageUrl: e.imageUrl }} style={styles.editArt} />
                  </Pressable>
                ))}
              </ScrollView>
            )}

            {pages && creators}
          </>
        }
        right={
          <>
            {data && data.trending.length > 0 && (
              <View style={{ gap: 12 }}>
                <SectionHead
                  title={t('Trending *now*')}
                  onAll={() => router.push({ pathname: '/discover/list', params: { category: 'trending' } })}
                />
                {pages ? (
                  <Grid cards={data.trending} badge={(c) => (c.viewCount ? views(c.viewCount) : null)} />
                ) : (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ marginHorizontal: -space.gutter }}
                    contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 12 }}
                  >
                    {data.trending.map((c) => (
                      <TrendingCard key={c.id} card={c} saved={!!savedId(c)} onSave={() => save(c)} />
                    ))}
                  </ScrollView>
                )}
              </View>
            )}

            {data && data.quick.length > 0 && (
              <View style={{ gap: 12 }}>
                <SectionHead
                  title={t('Quick *weeknight*')}
                  onAll={() => router.push({ pathname: '/discover/list', params: { category: 'quick' } })}
                />
                <Grid cards={data.quick} badge={(c) => (c.totalMinutes ? t('{n} min', { n: c.totalMinutes }) : null)} />
              </View>
            )}

            {!pages && creators}
          </>
        }
      />
      {sheet}
    </View>
  );
}

/**
 * Edit titles sit beside the art in a narrow column: the size comes down until the longest word
 * fits on a line, so it never breaks mid-word. Display type runs about 0.55em a letter.
 */
function editTitleSize(title: string, column: number) {
  const longest = Math.max(...title.split(/\s+/).map((w) => w.length));
  return Math.max(18, Math.min(28, Math.floor(column / (longest * 0.55))));
}

/** `title` has its italic part in stars. */
function SectionHead({ title, onAll }: { title: string; onAll: () => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <Display size={26}>
        {rich(title, (s) => (
          <Italic>{s}</Italic>
        ))}
      </Display>
      <Pressable accessibilityRole="button" onPress={onAll} hitSlop={8}>
        <Line style={type.link}>{t('View all')}</Line>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  cat: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  catText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  notice: {
    paddingVertical: 22,
    paddingHorizontal: 20,
    borderRadius: 28,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    alignItems: 'center',
    gap: 10,
  },
  editHero: { flexDirection: 'row', gap: 14, padding: 14, borderRadius: 24, backgroundColor: color.surface },
  editArt: {
    width: 130,
    height: 190,
    borderTopLeftRadius: 70,
    borderTopRightRadius: 70,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  handle: { maxWidth: 86, fontFamily: font.medium, fontSize: 12, color: color.ink },
  follow: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: color.ink,
    justifyContent: 'center',
  },
  followText: { fontFamily: font.medium, fontSize: 12, color: color.ink },
});
