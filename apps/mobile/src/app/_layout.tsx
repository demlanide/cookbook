import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { AndroidShareIntake } from '@/components/android-share-intake';
import { BesideStrip, Measured } from '@/components/beside-strip';
import { ShareBridge } from '@/components/share-bridge';
import { ImportRunner } from '@/components/import-runner';
import { PurchaseRunner } from '@/components/purchase-runner';
import { SyncRunner } from '@/components/sync-runner';
import { WidgetRunner } from '@/components/widget-runner';
import { migrate } from '@/db/migrate';
import { fonts } from '@/fonts';
import { useAfterLaunch } from '@/lib/after-launch';
import { carryOverDatabase, DATABASE_NAME } from '@/lib/carry-over';
import { color } from '@/theme';

SplashScreen.preventAutoHideAsync();
// Before the library is opened for the first time this launch.
carryOverDatabase();

// Cook-mode timers ring as local notifications; show them even with the app open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Sync and import pickup, started once the first screen is up so launching isn't slowed by the network. */
function BackgroundWork() {
  const ready = useAfterLaunch();
  if (!ready) return null;
  return (
    <>
      <SyncRunner />
      <PurchaseRunner />
      <ImportRunner />
      <WidgetRunner />
    </>
  );
}

/** Opened from a widget or a link, a sheet still has the tabs behind it. */
export const unstable_settings = { anchor: '(tabs)' };

/** Pages that open over the whole app, as full-screen modals. */
const FULL_SCREEN = ['recipe/[id]/cook', 'recipe/[id]/done', 'premium'];

export default function RootLayout() {
  const [loaded, error] = useFonts(fonts);

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <SQLiteProvider databaseName={DATABASE_NAME} onInit={migrate} options={{ enableChangeListener: true }}>
      <StatusBar style="dark" />
      <BackgroundWork />
      <ShareBridge />
      {Platform.OS === 'android' && <AndroidShareIntake />}
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}
        screenLayout={({ route, children }) => {
          // These are stacks of their own, which cut off what reaches into the strip: they see to it inside.
          if (route.name === '(sheet)' || route.name === 'onboarding') return children;
          const page = <BesideStrip>{children}</BesideStrip>;
          return FULL_SCREEN.includes(route.name) ? <Measured>{page}</Measured> : page;
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(sheet)" options={{ presentation: 'modal' }} />
        <Stack.Screen name="recipe/[id]/index" />
        <Stack.Screen name="recipe/[id]/cook" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="recipe/[id]/done" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="profile" />
        <Stack.Screen name="collections" />
        <Stack.Screen name="search" />
        <Stack.Screen name="collection/[id]" />
        <Stack.Screen name="premium" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="discover/list" />
        <Stack.Screen name="discover/search" options={{ animation: 'fade', animationDuration: 200 }} />
        <Stack.Screen name="discover/[id]" />
        <Stack.Screen name="discover/edit/[id]" />
      </Stack>
    </SQLiteProvider>
  );
}
