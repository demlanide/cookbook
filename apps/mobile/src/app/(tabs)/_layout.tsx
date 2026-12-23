import { Redirect, router, usePathname } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useEffect, useRef } from 'react';

import { TabBar } from '@/components/tab-bar';
import { countRecipes } from '@/db/repo';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';

export default function TabsLayout() {
  const settings = useDbQuery(getSettings, []);
  const recipeCount = useDbQuery(countRecipes, []);
  const onboarded = settings?.onboarded;

  // Nothing saved yet: open on Discover, where there is something to look at and save. Decided
  // once when the tabs open, so an empty Library can still be opened from the tab bar afterwards.
  // Opened from a widget or a link, that place wins.
  const atHome = usePathname() === '/';
  const startDecided = useRef(false);
  useEffect(() => {
    if (startDecided.current || !onboarded || recipeCount === undefined) return;
    startDecided.current = true;
    if (recipeCount === 0 && atHome) router.replace('/discover');
  }, [onboarded, recipeCount, atHome]);

  if (!settings || recipeCount === undefined) return null;
  // First launch: diet, calorie goal and how to save from other apps.
  if (!settings.onboarded) return <Redirect href="/onboarding" />;

  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="discover" />
      <Tabs.Screen name="meals" />
      <Tabs.Screen name="groceries" />
    </Tabs>
  );
}
