import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ALLERGEN_LABEL,
  DIET_LABEL,
  MACRO_SPLIT_LABEL,
  WATER_GLASS_ML,
  clampGoal,
  MIN_KCAL_GOAL,
  macroGoals,
  type MacroSplit,
} from '@dinnershelf/shared';

import { useAiConsent, useAiConsentAllowed } from '@/components/ai-consent';
import { AppleButton } from '@/components/apple-button';
import { useHealthConsent } from '@/components/health-consent';
import { GoogleButton } from '@/components/google-button';
import { ChevronRight, Person } from '@/components/icons';
import { SystemButton } from '@/components/system-button';
import {
  Chip,
  Display,
  Eyebrow,
  Italic,
  PrimaryButton,
  SecondaryButton,
  Segmented,
  Stepper,
  SwitchRow,
} from '@/components/ui';
import { listCollections, listRecipes } from '@/db/repo';
import { getSettings, saveSettings, withdrawHealthData } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { deleteAccount, signInWithApple, signInWithGoogle, signOut } from '@/lib/account';
import { lastSyncedAt, pendingChanges, syncNow } from '@/lib/sync';
import { setAiConsent } from '@/lib/ai-consent';
import { openManageSubscription, useCanBuy } from '@/lib/billing';
import { useRemote } from '@/lib/discover';
import { fetchPlan, shortDay } from '@/lib/plan';
import { CREATORS_URL, HEALTH_DATA_URL, PRIVACY_URL, TERMS_URL } from '@/lib/config';
import { PHONE, plural } from '@/lib/format';
import { color, font, space, type } from '@/theme';

export default function ProfileScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const settings = useDbQuery(getSettings, []);
  const recipes = useDbQuery(listRecipes, []);
  const synced = useDbQuery(lastSyncedAt, []);
  const pending = useDbQuery(pendingChanges, []) ?? 0;
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const planRemote = useRemote(fetchPlan, [settings?.account?.id]);
  const plan = planRemote.data;
  const canBuy = useCanBuy();
  // Back from Stripe: read the plan again, and once more after the webhook has had a moment.
  const reloadPlan = () => {
    planRemote.reload();
    setTimeout(planRemote.reload, 2500);
  };
  const collections = useDbQuery(listCollections, []);
  const ai = useAiConsent();
  const aiAllowed = useAiConsentAllowed();
  const health = useHealthConsent(settings);
  if (!settings || !recipes || !collections) return <View style={styles.screen} />;

  const cooked = recipes.reduce((s, r) => s + r.cookedCount, 0);
  const account = settings.account;
  const displayName = account?.name ?? account?.email?.split('@')[0] ?? null;
  const fail = (err: unknown) => Alert.alert('That didn’t work', (err as Error).message);
  const syncAgain = async () => {
    setSyncing(true);
    const result = await syncNow(db);
    setSyncing(false);
    setSyncError(
      result === 'offline'
        ? 'Can’t reach Dinner Shelf right now.'
        : result === 'failed'
          ? 'Sync didn’t finish. Try again.'
          : null,
    );
  };
  const apple = () => signInWithApple(db).catch(fail);
  const google = () => signInWithGoogle(db).catch(fail);
  const confirmWithdraw = () =>
    Alert.alert(
      'Turn off calorie and water tracking?',
      'Your food and water logs and goal will be deleted from your account within 30 days. Recipes and meal plans stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Turn off', style: 'destructive', onPress: () => withdrawHealthData(db).catch(fail) },
      ],
    );
  const openEatingSupport = () =>
    Alert.alert('Support with eating', 'Free, confidential help from people who understand.', [
      {
        text: 'NEDA (United States)',
        onPress: () => Linking.openURL('https://www.nationaleatingdisorders.org/get-help/'),
      },
      { text: 'NEDIC (Canada)', onPress: () => Linking.openURL('https://nedic.ca/contact/') },
      { text: 'Close', style: 'cancel' },
    ]);
  const confirmDelete = () =>
    Alert.alert(
      'Delete your account?',
      `Your backup and account are deleted from Dinner Shelf’s server, and Premium, if you have it, is cancelled first. Recipes on this ${PHONE} stay.`,
      [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Delete account', style: 'destructive', onPress: () => deleteAccount(db).catch(fail) },
      ],
    );
  const m = macroGoals(settings.kcalGoal, settings.macroSplit);
  const diet = [
    ...settings.diets.map((d) => DIET_LABEL[d]),
    ...settings.allergies.map((a) => `No ${ALLERGEN_LABEL[a].toLowerCase()}`),
  ];

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={{
          paddingTop: insets.top + 8,
          paddingBottom: insets.bottom + 40,
          paddingHorizontal: space.gutter,
          gap: 22,
        }}
      >
        <View style={styles.header}>
          {/* Room for the back button, which stays pinned over the scroll like iOS's own. */}
          <View style={{ width: 48 }} />
          <Eyebrow>Profile</Eyebrow>
          <View style={{ width: 48 }} />
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <View style={styles.avatar} accessibilityElementsHidden>
            {displayName ? (
              <Text style={{ fontFamily: font.displayItalic, fontSize: 30, color: color.onTonal }}>
                {displayName.charAt(0).toUpperCase()}
              </Text>
            ) : (
              <Person size={30} color={color.onTonal} />
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            {displayName ? (
              <Display size={30}>{displayName}</Display>
            ) : (
              <Display size={30}>
                Your <Italic>kitchen</Italic>
              </Display>
            )}
            <Text style={type.small}>
              {plural(recipes.length, 'recipe')} · {plural(collections.length, 'collection')} · {cooked} cooked
            </Text>
          </View>
        </View>

        {plan && (
          <View style={styles.planCard}>
            <Text style={type.eyebrow}>{plan.premium ? 'Dinner Shelf Premium' : 'Free plan'}</Text>
            {plan.premium ? (
              <Text style={[type.body, { lineHeight: 21 }]}>
                Unlimited AI.{' '}
                {plan.status === 'trialing' && plan.trialEnd
                  ? `Free trial until ${shortDay(plan.trialEnd)}.`
                  : plan.renewsAt
                    ? `${plan.interval === 'month' ? 'Monthly. ' : ''}${plan.cancelAtPeriodEnd ? 'Ends' : 'Renews'} ${shortDay(plan.renewsAt)}.`
                    : ''}
              </Text>
            ) : (
              <View style={{ gap: 4 }}>
                <Text style={[type.body, { lineHeight: 21 }]}>
                  {plan.importsUsed} of {plan.importLimit} AI uses this month. Unlimited with{' '}
                  <Text style={{ fontFamily: font.displayItalic }}>Premium</Text>.
                </Text>
                <Text style={type.small}>
                  Imports, food from a photo or text, recipes and answers from the AI, and calorie estimates use one.
                  Typing things in, search and planning never do.
                </Text>
              </View>
            )}
            {plan.premium ? (
              <View style={{ gap: 10 }}>
                <SecondaryButton
                  label="Manage subscription"
                  onPress={() => openManageSubscription().then(reloadPlan).catch(fail)}
                />
                {!plan.cancelAtPeriodEnd && (
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => openManageSubscription('cancel').then(reloadPlan).catch(fail)}
                    style={{ alignSelf: 'center' }}
                  >
                    <Text style={[type.link, { color: color.muted }]}>
                      {plan.status === 'trialing' ? 'Cancel free trial' : 'Cancel subscription'}
                    </Text>
                  </Pressable>
                )}
              </View>
            ) : canBuy !== false ? (
              <PrimaryButton label="Try 7 days free" onPress={() => router.push('/paywall')} style={{ height: 52 }} />
            ) : null}
          </View>
        )}

        <View style={styles.row}>
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={type.bodyMedium}>Cooking for</Text>
            <Text style={type.small}>
              {settings.household === 1
                ? 'Just you · a portion a meal'
                : `${settings.household} people, you included · your log counts your portion`}
            </Text>
          </View>
          <Stepper
            value={String(settings.household)}
            onLess={() => saveSettings(db, { household: Math.max(1, settings.household - 1) })}
            onMore={() => saveSettings(db, { household: Math.min(16, settings.household + 1) })}
            lessLabel="Fewer people"
            moreLabel="More people"
          />
        </View>

        <View style={{ gap: 12 }}>
          <Display size={22}>
            Daily <Italic>goals</Italic>
          </Display>
          <SwitchRow
            title="Track calories"
            note={settings.tracking ? 'Meals shows what is left for the day' : 'Calories still show on every recipe'}
            value={settings.tracking}
            onChange={async (tracking) => {
              if (tracking && !(await health.ensure())) return;
              await saveSettings(db, { tracking });
            }}
          />
          {settings.tracking && (
            <>
              <View style={styles.row}>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={type.bodyMedium}>Calories</Text>
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={6}
                    onPress={() => router.push('/onboarding/goal?edit=1')}
                  >
                    <Text style={[type.link, { fontSize: 12, color: color.muted }]}>Recalculate from body stats</Text>
                  </Pressable>
                </View>
                <Stepper
                  value={settings.kcalGoal.toLocaleString('en-US')}
                  onLess={() => saveSettings(db, { kcalGoal: clampGoal(settings.kcalGoal - 50) })}
                  onMore={() => saveSettings(db, { kcalGoal: clampGoal(settings.kcalGoal + 50) })}
                  lessLabel="Lower calorie goal"
                  moreLabel="Raise calorie goal"
                />
              </View>
              {settings.kcalGoal <= MIN_KCAL_GOAL && (
                <Text style={[type.small, { lineHeight: 17 }]}>
                  {MIN_KCAL_GOAL.toLocaleString('en-US')} kcal is the lowest goal Dinner Shelf sets. Please talk to a
                  health professional before going lower.
                </Text>
              )}
              <View style={{ gap: 8 }}>
                <Text style={type.small}>Macro split</Text>
                <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {(Object.keys(MACRO_SPLIT_LABEL) as MacroSplit[]).map((k) => (
                    <Chip
                      key={k}
                      label={MACRO_SPLIT_LABEL[k]}
                      size={40}
                      selected={settings.macroSplit === k}
                      onPress={() => saveSettings(db, { macroSplit: k })}
                    />
                  ))}
                </View>
                <Text style={type.small}>
                  Protein {m.protein} g · Carbs {m.carbs} g · Fat {m.fat} g
                </Text>
              </View>
            </>
          )}
          <SwitchRow
            title="Track water"
            note={
              settings.trackWater
                ? `${settings.waterGoal} glasses a day, in Meals under each day`
                : 'A glass counter for each day in Meals'
            }
            value={settings.trackWater}
            onChange={async (trackWater) => {
              if (trackWater && !(await health.ensure())) return;
              await saveSettings(db, { trackWater });
            }}
          />
          {settings.trackWater && (
            <View style={styles.row}>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={type.bodyMedium}>Water a day</Text>
                <Text style={type.small}>Glasses of {WATER_GLASS_ML} ml</Text>
              </View>
              <Stepper
                value={String(settings.waterGoal)}
                onLess={() => saveSettings(db, { waterGoal: Math.max(4, settings.waterGoal - 1) })}
                onMore={() => saveSettings(db, { waterGoal: Math.min(16, settings.waterGoal + 1) })}
                lessLabel="Fewer glasses"
                moreLabel="More glasses"
              />
            </View>
          )}
        </View>

        <View style={{ gap: 4 }}>
          <Display size={22}>Preferences</Display>
          <LinkRow
            title="Diet & allergies"
            note={diet.length ? diet.join(', ') : 'Anything, no allergies'}
            onPress={() => router.push('/onboarding/diet?edit=1')}
          />
          <LinkRow
            title="Save from other apps"
            note="How to use Save to Dinner Shelf in the Share menu"
            onPress={() => router.push('/onboarding/share?edit=1')}
          />
          {/* The selector gets the full width under its label, so "As written" fits whole. */}
          <View style={{ paddingVertical: 12, gap: 10, borderBottomWidth: 1, borderBottomColor: color.line }}>
            <View style={{ gap: 1 }}>
              <Text style={type.bodyMedium}>Units</Text>
              <Text style={type.small}>Amounts and oven temperatures</Text>
            </View>
            <View>
              <Segmented<'as_written' | 'metric' | 'us'>
                label="Units"
                height={36}
                options={[
                  ['as_written', 'As written'],
                  ['metric', 'Metric'],
                  ['us', 'US'],
                ]}
                value={settings.units ?? 'as_written'}
                onChange={(u) => saveSettings(db, { units: u === 'as_written' ? null : u })}
              />
            </View>
          </View>
          <View style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: color.line }}>
            <SwitchRow
              title="Share link imports to Discover"
              note="Recipes you save from public posts appear in Discover, credited to their creator. Nobody sees who saved them."
              value={settings.shareImports}
              onChange={(shareImports) => saveSettings(db, { shareImports })}
            />
          </View>
          <View style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: color.line }}>
            <SwitchRow
              title="AI reading"
              note={
                aiAllowed
                  ? 'Links, screenshots, photos and meals you describe are read by Anthropic’s Claude AI.'
                  : 'Off. Nothing you share is sent to AI; importing or counting calories asks first.'
              }
              value={aiAllowed}
              // On shows what it means and asks; off takes effect right away.
              onChange={(on) => (on ? void ai.ensure() : setAiConsent(false))}
            />
          </View>
          <LinkRow
            title="Always at home"
            note={settings.staples.length ? settings.staples.join(', ') : 'Nothing skipped on grocery lists'}
            onPress={() => router.navigate('/groceries')}
          />
        </View>

        <View style={{ gap: 0 }}>
          <Display size={22} style={{ marginBottom: 6 }}>
            Health <Italic>&amp; legal</Italic>
          </Display>
          {settings.healthConsentAt ? (
            <LinkRow
              title="Health data"
              note={`Calorie and water tracking allowed since ${new Date(settings.healthConsentAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}. Tap to withdraw.`}
              onPress={confirmWithdraw}
            />
          ) : (
            <LinkRow
              title="Health data"
              note="Not shared. Calorie and water tracking ask first."
              onPress={() => Linking.openURL(`${PRIVACY_URL}#health`)}
            />
          )}
          <LinkRow
            title="Worried about your eating?"
            note="You can turn off calorie tracking above. Support: NEDA (US) and NEDIC (Canada)."
            onPress={openEatingSupport}
          />
          <LinkRow title="Terms of Use" note="dinnershelf.com/terms" onPress={() => Linking.openURL(TERMS_URL)} />
          <LinkRow title="Privacy Policy" note="dinnershelf.com/privacy" onPress={() => Linking.openURL(PRIVACY_URL)} />
          <LinkRow
            title="Consumer Health Data"
            note="dinnershelf.com/health-data"
            onPress={() => Linking.openURL(HEALTH_DATA_URL)}
          />
          <LinkRow
            title="Creators & copyright"
            note="Remove, credit or claim a recipe"
            onPress={() => Linking.openURL(CREATORS_URL)}
          />
        </View>

        <View style={{ gap: 10 }}>
          <Display size={22}>Account</Display>
          {account ? (
            <>
              <Text style={type.small}>
                Signed in{account.email ? ` as ${account.email}` : ''}
                {account.hasApple ? ' with Apple' : ''}.
              </Text>
              <View style={styles.row}>
                <Text style={[type.body, { flex: 1, fontSize: 14 }]}>
                  {syncing
                    ? 'Syncing…'
                    : (syncError ??
                      (pending > 0
                        ? `${plural(pending, 'change')} waiting to sync`
                        : synced
                          ? `Backed up · synced ${sinceText(synced)}`
                          : 'Not synced yet'))}
                </Text>
                <Pressable accessibilityRole="button" hitSlop={8} onPress={syncAgain} disabled={syncing}>
                  <Text style={type.link}>Sync now</Text>
                </Pressable>
              </View>
              <SecondaryButton label="Sign out" onPress={() => signOut(db).catch(fail)} />
              <Pressable accessibilityRole="button" onPress={confirmDelete} hitSlop={6} style={{ alignSelf: 'center' }}>
                <Text style={[type.link, { color: color.accent, lineHeight: 32 }]}>Delete account</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={type.small}>Sign in to back up your recipes and use them on your other devices.</Text>
              <AppleButton onPress={apple} />
              <GoogleButton onPress={google} />
              <SecondaryButton label="Continue with email" onPress={() => router.push('/account/email')} />
            </>
          )}
        </View>
        {ai.sheet}
        {health.sheet}
      </ScrollView>
      {/* The status bar keeps a white backing; content scrolls under it, not under the clock. */}
      <View pointerEvents="none" style={[styles.statusBacking, { height: insets.top }]} />
      <View style={[styles.back, { top: insets.top + 6 }]}>
        <SystemButton kind="back" label="Back to library" onPress={() => router.back()} />
      </View>
    </View>
  );
}

function sinceText(iso: string): string {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function LinkRow({ title, note, onPress }: { title: string; note: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.linkRow}>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={type.bodyMedium}>{title}</Text>
        <Text style={type.small} numberOfLines={2}>
          {note}
        </Text>
      </View>
      <ChevronRight size={16} color={color.borderStrong} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { position: 'absolute', left: space.gutter - 2 },
  statusBacking: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: color.bg },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: color.tonal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  planCard: { padding: 18, borderRadius: 24, backgroundColor: color.surface, gap: 10 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
});
