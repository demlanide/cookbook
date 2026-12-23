import { BodoniModa_500Medium, BodoniModa_500Medium_Italic } from '@expo-google-fonts/bodoni-moda';
import { Jost_400Regular, Jost_500Medium, Jost_600SemiBold, useFonts } from '@expo-google-fonts/jost';
import { Stack } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { AndroidShareIntake } from '@/components/android-share-intake';
import { ShareBridge } from '@/components/share-bridge';
import { modalScreen } from '@/components/modal';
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
        <Stack.Screen name="recipe/[id]/edit" options={modalScreen} />
        <Stack.Screen name="recipe/new" options={modalScreen} />
        <Stack.Screen name="recipe/[id]/cook" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="recipe/[id]/done" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="import" options={modalScreen} />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="profile" />
        <Stack.Screen name="collections" />
        <Stack.Screen name="search" />
        <Stack.Screen name="collection/[id]" />
        <Stack.Screen name="account/email" options={modalScreen} />
        <Stack.Screen name="paywall" options={modalScreen} />
        <Stack.Screen name="premium" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="discover/list" />
        <Stack.Screen name="discover/search" options={{ animation: 'fade', animationDuration: 200 }} />
        <Stack.Screen name="discover/[id]" />
        <Stack.Screen name="discover/edit/[id]" />
        <Stack.Screen name="discover/claim/[id]" options={modalScreen} />
        <Stack.Screen name="ask" options={modalScreen} />
        <Stack.Screen name="meals/add" options={modalScreen} />
        <Stack.Screen name="meals/quick" options={modalScreen} />
        <Stack.Screen name="meals/scan" options={modalScreen} />
        <Stack.Screen name="meals/plan" options={modalScreen} />
        <Stack.Screen name="meals/choose" options={modalScreen} />
      </Stack>
    </SQLiteProvider>
  );
}
