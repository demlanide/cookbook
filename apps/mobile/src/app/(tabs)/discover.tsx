import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CATEGORY_LABEL, visibleCategories, toneFor, type DiscoverCreator } from '@ladle/shared';

import { DiscoverArt, Grid, TrendingCard } from '@/components/discover-cards';
import { useDiscoverSave } from '@/components/discover-save';
import { Search } from '@/components/icons';
import { TAB_BAR_CLEARANCE } from '@/components/tab-bar';
import { Display, Eyebrow, Italic, PrimaryButton, SecondaryButton } from '@/components/ui';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { fetchHome, setFollow, useRemote } from '@/lib/discover';
import { plural } from '@/lib/format';
import { color, font, space, type } from '@/theme';

export default function DiscoverScreen() {
  const insets = useSafeAreaInsets();
  const settings = useDbQuery(getSettings, []);
  const signedIn = !!settings?.account;
  const home = useRemote(fetchHome, [signedIn]);
  const { save, savedId, sheet } = useDiscoverSave();
  const [follows, setFollows] = useState<Record<string, boolean>>({});

  // Fresh numbers each time the tab comes back into view.
  const { reload } = home;
  useFocusEffect(useCallback(() => reload(), [reload]));

  const data = home.data;
  const isFollowing = (c: DiscoverCreator) => follows[c.key] ?? c.following;
  const toggleFollow = async (c: DiscoverCreator) => {
    if (!signedIn) {
      return Alert.alert('Sign in to follow creators', 'Following needs an account, so it works on all your devices.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Sign in', onPress: () => router.push('/profile') },
      ]);
    }
    const on = !isFollowing(c);
    setFollows((f) => ({ ...f, [c.key]: on }));
    if (!(await setFollow(c.key, on))) setFollows((f) => ({ ...f, [c.key]: !on }));
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 12,
          paddingBottom: TAB_BAR_CLEARANCE,
          paddingHorizontal: space.gutter,
          gap: 18,
        }}
      >
        <View style={{ gap: 4 }}>
          <Eyebrow>{data?.edits.length ? 'Curated weekly' : 'What people are saving'}</Eyebrow>
          <Display size={50} italic>
            Discover
          </Display>
        </View>

        <Pressable
          accessibilityRole="search"
          onPress={() => router.push({ pathname: '/discover/list', params: { search: '1' } })}
          style={styles.search}
        >
          <Search size={18} />
          <Text style={[type.body, { color: color.muted }]}>Recipes, ingredients, creators</Text>
        </Pressable>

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
              <Text style={styles.catText}>{CATEGORY_LABEL[c]}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {!data && home.error && (
          <View style={styles.notice}>
            <Text style={[type.body, { textAlign: 'center' }]}>{home.error}</Text>
            <SecondaryButton label="Try again" onPress={home.reload} style={{ alignSelf: 'stretch' }} />
          </View>
        )}

        {data && data.trending.length === 0 && (
          <View style={styles.notice}>
            <Display size={26} style={{ textAlign: 'center' }}>
              Fills up <Italic>as people save</Italic>
            </Display>
            <Text style={[type.small, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>
              Recipes saved from TikTok, Instagram, YouTube and the web show up here, credited to their creator.
            </Text>
            <PrimaryButton
              label="Import a recipe"
              onPress={() => router.push('/import')}
              style={{ alignSelf: 'stretch', height: 52 }}
            />
          </View>
        )}

        {data?.edits[0] && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/discover/edit/${data.edits[0].id}`)}
            style={styles.editHero}
          >
            <View style={{ flex: 1, justifyContent: 'space-between', paddingVertical: 4, paddingLeft: 4 }}>
              <Text style={type.source}>The Edit · No. {data.edits[0].number}</Text>
              <View style={{ gap: 8 }}>
                <Display size={28}>{data.edits[0].title}</Display>
                <Text style={type.small}>
                  {plural(data.edits[0].recipeCount, 'recipe')} · {plural(data.edits[0].creatorCount, 'creator')}
                </Text>
              </View>
            </View>
            <DiscoverArt card={{ id: data.edits[0].id, imageUrl: data.edits[0].imageUrl }} style={styles.editArt} />
          </Pressable>
        )}

        {data && data.trending.length > 0 && (
          <View style={{ gap: 12 }}>
            <SectionHead
              title="Trending"
              italic="now"
              onAll={() => router.push({ pathname: '/discover/list', params: { category: 'trending' } })}
            />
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
          </View>
        )}

        {data && data.quick.length > 0 && (
          <View style={{ gap: 12 }}>
            <SectionHead
              title="Quick"
              italic="weeknight"
              onAll={() => router.push({ pathname: '/discover/list', params: { category: 'quick' } })}
            />
            <Grid cards={data.quick} badge={(c) => (c.totalMinutes ? `${c.totalMinutes} min` : null)} />
          </View>
        )}

        {data && data.creators.length > 0 && (
          <View style={{ gap: 12 }}>
            <Display size={26}>
              Creators <Italic>to follow</Italic>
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
                      accessibilityLabel={`${c.handle}, ${plural(c.recipeCount, 'recipe')}`}
                      onPress={() =>
                        router.push({ pathname: '/discover/list', params: { creator: c.key, title: c.handle } })
                      }
                      style={{ alignItems: 'center', gap: 6 }}
                    >
                      <View style={[styles.avatar, { backgroundColor: toneFor(c.key) }]}>
                        <Text style={styles.avatarText}>{c.handle.replace('@', '').charAt(0).toUpperCase()}</Text>
                      </View>
                      <Text style={styles.handle} numberOfLines={1}>
                        {c.handle}
                      </Text>
                      <Text style={[type.small, { fontSize: 11 }]}>{plural(c.recipeCount, 'recipe')}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={on ? `Following ${c.handle}` : `Follow ${c.handle}`}
                      onPress={() => toggleFollow(c)}
                      style={[styles.follow, on && { backgroundColor: color.ink }]}
                    >
                      <Text style={[styles.followText, on && { color: color.onInk }]}>
                        {on ? 'Following' : 'Follow'}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        )}

        {data && data.edits.length > 1 && (
          <View style={{ gap: 12 }}>
            <Display size={26}>
              More <Italic>Edits</Italic>
            </Display>
            {data.edits.slice(1).map((e) => (
              <Pressable
                key={e.id}
                accessibilityRole="button"
                onPress={() => router.push(`/discover/edit/${e.id}`)}
                style={styles.editRow}
              >
                <DiscoverArt card={{ id: e.id, imageUrl: e.imageUrl }} style={styles.editRowArt} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={type.source}>The Edit · No. {e.number}</Text>
                  <Text style={{ fontFamily: font.display, fontSize: 20, lineHeight: 23, color: color.ink }}>
                    {e.title}
                  </Text>
                  <Text style={type.small}>{plural(e.recipeCount, 'recipe')}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
      {sheet}
    </View>
  );
}

function SectionHead({ title, italic, onAll }: { title: string; italic: string; onAll: () => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <Display size={26}>
        {title} <Italic>{italic}</Italic>
      </Display>
      <Pressable accessibilityRole="button" onPress={onAll} hitSlop={8}>
        <Text style={type.link}>View all</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  search: {
    height: 52,
    borderRadius: 26,
    backgroundColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
  },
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
  avatar: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: font.displayItalic, fontSize: 24, color: color.onInk },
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
  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: 22,
    backgroundColor: color.surface,
  },
  editRowArt: {
    width: 72,
    height: 92,
    borderTopLeftRadius: 36,
    borderTopRightRadius: 36,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
});
