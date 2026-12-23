import { BodoniModa_500Medium, BodoniModa_500Medium_Italic } from '@expo-google-fonts/bodoni-moda';
import { Jost_400Regular, Jost_500Medium, Jost_600SemiBold, useFonts } from '@expo-google-fonts/jost';
import { Stack } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AndroidShareIntake } from '@/components/android-share-intake';
import { ShareBridge } from '@/components/share-bridge';
import { ImportRunner } from '@/components/import-runner';
import { SyncRunner } from '@/components/sync-runner';
import { WidgetRunner } from '@/components/widget-runner';
import { migrate } from '@/db/migrate';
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
      <ImportRunner />
      <WidgetRunner />
    </>
  );
}

export default function RootLayout() {
  // A modal is a sheet below the status bar on iOS, but a full screen on Android: room for the bar there.
  const top = useSafeAreaInsets().top;
  const sheet = {
    presentation: 'modal' as const,
    ...(Platform.OS === 'android' ? { contentStyle: { backgroundColor: color.bg, paddingTop: top } } : {}),
  };
  // Jost's useFonts loads any font map, Bodoni included.
  const [loaded, error] = useFonts({
    BodoniModa_500Medium,
    BodoniModa_500Medium_Italic,
    Jost_400Regular,
    Jost_500Medium,
    Jost_600SemiBold,
  });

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
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="recipe/[id]/index" />
        <Stack.Screen name="recipe/[id]/edit" options={sheet} />
        <Stack.Screen name="recipe/new" options={sheet} />
        <Stack.Screen name="recipe/[id]/cook" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="recipe/[id]/done" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="import" options={sheet} />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="profile" />
        <Stack.Screen name="collections" />
        <Stack.Screen name="search" />
        <Stack.Screen name="collection/[id]" />
        <Stack.Screen name="account/email" options={sheet} />
        <Stack.Screen name="paywall" options={sheet} />
        <Stack.Screen name="premium" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="discover/list" />
        <Stack.Screen name="discover/search" options={{ animation: 'fade', animationDuration: 200 }} />
        <Stack.Screen name="discover/[id]" />
        <Stack.Screen name="discover/edit/[id]" />
        <Stack.Screen name="discover/claim/[id]" options={sheet} />
        <Stack.Screen name="ask" options={sheet} />
        <Stack.Screen name="meals/add" options={sheet} />
        <Stack.Screen name="meals/quick" options={sheet} />
        <Stack.Screen name="meals/plan" options={sheet} />
      </Stack>
    </SQLiteProvider>
  );
}
