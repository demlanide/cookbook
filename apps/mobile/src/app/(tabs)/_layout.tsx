import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { TabBar } from '@/components/tab-bar';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';

export default function TabsLayout() {
  const settings = useDbQuery(getSettings, []);
  if (!settings) return null;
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
