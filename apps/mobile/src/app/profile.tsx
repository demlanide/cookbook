import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  DIET_LABEL,
  MACRO_SPLIT_LABEL,
  WATER_GLASS_ML,
  clampGoal,
  MIN_KCAL_GOAL,
  macroGoals,
  type Allergen,
  type MacroSplit,
} from '@dinnershelf/shared';

import { useAiConsent, useAiConsentAllowed } from '@/components/ai-consent';
import { AppleButton } from '@/components/apple-button';
import { useHealthConsent } from '@/components/health-consent';
import { GoogleButton } from '@/components/google-button';
import { ChevronRight, Person } from '@/components/icons';
import { usePageTop, PageBar } from '@/components/page-bar';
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
import { commas, date, gap, num, rich, t, tn } from '@/i18n';
import { deleteAccount, signInWithApple, signInWithGoogle, signOut } from '@/lib/account';
import { lastSyncedAt, pendingChanges, syncNow } from '@/lib/sync';
import { setAiConsent } from '@/lib/ai-consent';
import { openManageSubscription, useOffer } from '@/lib/billing';
import { useRemote } from '@/lib/discover';
import { fetchPlan, shortDay, type Plan } from '@/lib/plan';
import { CREATORS_URL, HEALTH_DATA_URL, PRIVACY_URL, TERMS_URL } from '@/lib/config';
import { Pages } from '@/components/pages';
import { useScreen } from '@/lib/screen';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

export default function ProfileScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const pageTop = usePageTop();
  const { side } = useScreen();
  const settings = useDbQuery(getSettings, []);
  const recipes = useDbQuery(listRecipes, []);
  const synced = useDbQuery(lastSyncedAt, []);
  const pending = useDbQuery(pendingChanges, []) ?? 0;
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const planRemote = useRemote(fetchPlan, [settings?.account?.id]);
  const plan = planRemote.data;
  const offer = useOffer();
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
  const fail = (err: unknown) => Alert.alert(t('That didn’t work'), (err as Error).message);
  const syncAgain = async () => {
    setSyncing(true);
    const result = await syncNow(db);
    setSyncing(false);
    setSyncError(
      result === 'offline'
        ? t('Can’t reach Dinner Shelf right now.')
        : result === 'failed'
          ? t('Sync didn’t finish. Try again.')
          : null,
    );
  };
  const apple = () => signInWithApple(db).catch(fail);
  const google = () => signInWithGoogle(db).catch(fail);
  const confirmWithdraw = () =>
    Alert.alert(
      t('Turn off calorie and water tracking?'),
      t(
        'Your food and water logs and goal will be deleted from your account within 30 days. Recipes and meal plans stay.',
      ),
      [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Turn off'), style: 'destructive', onPress: () => withdrawHealthData(db).catch(fail) },
      ],
    );
  const openEatingSupport = () =>
    Alert.alert(t('Support with eating'), t('Free, confidential help from people who understand.'), [
      {
        text: t('NEDA (United States)'),
        onPress: () => Linking.openURL('https://www.nationaleatingdisorders.org/get-help/'),
      },
      { text: t('NEDIC (Canada)'), onPress: () => Linking.openURL('https://nedic.ca/contact/') },
      { text: t('Close'), style: 'cancel' },
    ]);
  const confirmDelete = () =>
    Alert.alert(
      t('Delete your account?'),
      [
        t('Your backup and account are deleted from Dinner Shelf’s server.'),
        plan?.premium && plan.provider === 'apple'
          ? t(
              'Only you can cancel Premium bought through Apple: do it in Manage subscription first, or it keeps renewing.',
            )
          : t('Premium, if you have it, is cancelled first.'),
        Platform.OS === 'ios' ? t('Recipes on this iPhone stay.') : t('Recipes on this phone stay.'),
      ].join(gap),
      [
        { text: t('Keep it'), style: 'cancel' },
        { text: t('Delete account'), style: 'destructive', onPress: () => deleteAccount(db).catch(fail) },
      ],
    );
  const m = macroGoals(settings.kcalGoal, settings.macroSplit);
  const diet = [...settings.diets.map((d) => t(DIET_LABEL[d])), ...settings.allergies.map((a) => NO_ALLERGEN[a])];

  return (
    <View style={styles.screen}>
      <Pages
        top={pageTop}
        bottom={insets.bottom + 40}
        gap={22}
        left={
          <>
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
                  <Display fit size={30}>
                    {rich(t('Your *kitchen*'), (s) => (
                      <Italic>{s}</Italic>
                    ))}
                  </Display>
                )}
                <Line style={type.small}>
                  {tn(recipes.length, '{n} recipe', '{n} recipes')} ·{' '}
                  {tn(collections.length, '{n} collection', '{n} collections')} ·{' '}
                  {tn(cooked, '{n} cooked', '{n} cooked')}
                </Line>
              </View>
            </View>

            {plan && (
              <View style={styles.planCard}>
                <Line style={type.eyebrow}>{plan.premium ? t('Dinner Shelf Premium') : t('Free plan')}</Line>
                {plan.premium ? (
                  <Text style={[type.body, { lineHeight: 21 }]}>
                    {t('Unlimited AI.')}
                    {gap}
                    {plan.status === 'trialing' && plan.trialEnd
                      ? t('Free trial until {day}.', { day: shortDay(plan.trialEnd) })
                      : plan.renewsAt
                        ? renewalText(plan, shortDay(plan.renewsAt))
                        : ''}
                  </Text>
                ) : (
                  <View style={{ gap: 4 }}>
                    <Text style={[type.body, { lineHeight: 21 }]}>
                      {rich(
                        tn(
                          plan.importLimit ?? 0,
                          '{used} of {n} AI uses this month. Unlimited with *Premium*.',
                          '{used} of {n} AI uses this month. Unlimited with *Premium*.',
                          { used: plan.importsUsed },
                        ),
                        (s) => (
                          <Text style={{ fontFamily: font.displayItalic }}>{s}</Text>
                        ),
                      )}
                    </Text>
                    <Text style={type.small}>
                      {t(
                        'Imports, food from a photo or text, recipes and answers from the AI, and calorie estimates use one. Typing things in, search and planning never do.',
                      )}
                    </Text>
                  </View>
                )}
                {plan.premium ? (
                  <View style={{ gap: 10 }}>
                    <SecondaryButton
                      label={t('Manage subscription')}
                      onPress={() => openManageSubscription(plan.provider).then(reloadPlan).catch(fail)}
                    />
                    {!plan.cancelAtPeriodEnd && (
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={() => openManageSubscription(plan.provider, 'cancel').then(reloadPlan).catch(fail)}
                        style={{ alignSelf: 'center' }}
                      >
                        <Line style={[type.link, { color: color.muted }]}>
                          {plan.status === 'trialing' ? t('Cancel free trial') : t('Cancel subscription')}
                        </Line>
                      </Pressable>
                    )}
                  </View>
                ) : offer !== null ? (
                  <PrimaryButton
                    label={
                      offer?.trialDays ? tn(offer.trialDays, 'Try {n} day free', 'Try {n} days free') : t('Get Premium')
                    }
                    onPress={() => router.push('/paywall')}
                    style={{ height: 52 }}
                  />
                ) : null}
              </View>
            )}

            <View style={styles.row}>
              <View style={{ flex: 1, gap: 1 }}>
                <Line style={type.bodyMedium}>{t('Cooking for')}</Line>
                <Line style={type.small} numberOfLines={settings.household === 1 ? 1 : 2}>
                  {settings.household === 1
                    ? t('Just you · a portion a meal')
                    : tn(
                        settings.household,
                        '{n} person, you included · your log counts your portion',
                        '{n} people, you included · your log counts your portion',
                      )}
                </Line>
              </View>
              <Stepper
                value={String(settings.household)}
                onLess={() => saveSettings(db, { household: Math.max(1, settings.household - 1) })}
                onMore={() => saveSettings(db, { household: Math.min(16, settings.household + 1) })}
                lessLabel={t('Fewer people')}
                moreLabel={t('More people')}
              />
            </View>

            <View style={{ gap: 12 }}>
              <Display fit size={22}>
                {rich(t('Daily *goals*'), (s) => (
                  <Italic>{s}</Italic>
                ))}
              </Display>
              <SwitchRow
                title={t('Track calories')}
                note={
                  settings.tracking
                    ? t('Meals shows what is left for the day')
                    : t('Calories still show on every recipe')
                }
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
                      <Line style={type.bodyMedium}>{t('Calories')}</Line>
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={6}
                        onPress={() => router.push('/onboarding/goal?edit=1')}
                      >
                        <Line style={[type.link, { fontSize: 12, color: color.muted }]}>
                          {t('Recalculate from body stats')}
                        </Line>
                      </Pressable>
                    </View>
                    <Stepper
                      value={num(settings.kcalGoal)}
                      onLess={() => saveSettings(db, { kcalGoal: clampGoal(settings.kcalGoal - 50) })}
                      onMore={() => saveSettings(db, { kcalGoal: clampGoal(settings.kcalGoal + 50) })}
                      lessLabel={t('Lower calorie goal')}
                      moreLabel={t('Raise calorie goal')}
                    />
                  </View>
                  {settings.kcalGoal <= MIN_KCAL_GOAL && (
                    <Text style={[type.small, { lineHeight: 17 }]}>
                      {t(
                        '{n} kcal is the lowest goal Dinner Shelf sets. Please talk to a health professional before going lower.',
                        { n: num(MIN_KCAL_GOAL) },
                      )}
                    </Text>
                  )}
                  <View style={{ gap: 8 }}>
                    <Line style={type.small}>{t('Macro split')}</Line>
                    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {(Object.keys(MACRO_SPLIT_LABEL) as MacroSplit[]).map((k) => (
                        <Chip
                          key={k}
                          label={t(MACRO_SPLIT_LABEL[k])}
                          size={40}
                          selected={settings.macroSplit === k}
                          onPress={() => saveSettings(db, { macroSplit: k })}
                        />
                      ))}
                    </View>
                    <Line style={type.small}>{t('Protein {protein} g · Carbs {carbs} g · Fat {fat} g', m)}</Line>
                  </View>
                </>
              )}
              <SwitchRow
                title={t('Track water')}
                note={
                  settings.trackWater
                    ? tn(
                        settings.waterGoal,
                        '{n} glass a day, in Meals under each day',
                        '{n} glasses a day, in Meals under each day',
                      )
                    : t('A glass counter for each day in Meals')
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
                    <Line style={type.bodyMedium}>{t('Water a day')}</Line>
                    <Line style={type.small}>{t('Glasses of {n} ml', { n: WATER_GLASS_ML })}</Line>
                  </View>
                  <Stepper
                    value={String(settings.waterGoal)}
                    onLess={() => saveSettings(db, { waterGoal: Math.max(4, settings.waterGoal - 1) })}
                    onMore={() => saveSettings(db, { waterGoal: Math.min(16, settings.waterGoal + 1) })}
                    lessLabel={t('Fewer glasses')}
                    moreLabel={t('More glasses')}
                  />
                </View>
              )}
            </View>
          </>
        }
        right={
          <>
            <View style={{ gap: 4 }}>
              <Display fit size={22}>
                {t('Preferences')}
              </Display>
              <LinkRow
                title={t('Diet & allergies')}
                note={diet.length ? commas(diet) : t('Anything, no allergies')}
                onPress={() => router.push('/onboarding/diet?edit=1')}
              />
              <LinkRow
                title={t('Save from other apps')}
                note={t('How to use Save to Dinner Shelf in the Share menu')}
                onPress={() => router.push('/onboarding/share?edit=1')}
              />
              {/* The selector gets the full width under its label, so "As written" fits whole. */}
              <View style={{ paddingVertical: 12, gap: 10, borderBottomWidth: 1, borderBottomColor: color.line }}>
                <View style={{ gap: 1 }}>
                  <Line style={type.bodyMedium}>{t('Units')}</Line>
                  <Line style={type.small}>{t('Amounts and oven temperatures')}</Line>
                </View>
                <View>
                  <Segmented<'as_written' | 'metric' | 'us'>
                    label={t('Units')}
                    height={36}
                    options={[
                      ['as_written', t('As written')],
                      ['metric', t('Metric')],
                      ['us', t('US')],
                    ]}
                    value={settings.units ?? 'as_written'}
                    onChange={(u) => saveSettings(db, { units: u === 'as_written' ? null : u })}
                  />
                </View>
              </View>
              <View style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: color.line }}>
                <SwitchRow
                  title={t('Share link imports to Discover')}
                  note={t(
                    'Recipes you save from public posts appear in Discover, credited to their creator. Nobody sees who saved them.',
                  )}
                  value={settings.shareImports}
                  onChange={(shareImports) => saveSettings(db, { shareImports })}
                />
              </View>
              <View style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: color.line }}>
                <SwitchRow
                  title={t('AI reading')}
                  note={
                    aiAllowed
                      ? t('Links, screenshots, photos and meals you describe are read by Anthropic’s Claude AI.')
                      : t('Off. Nothing you share is sent to AI; importing or counting calories asks first.')
                  }
                  value={aiAllowed}
                  // On shows what it means and asks; off takes effect right away.
                  onChange={(on) => (on ? void ai.ensure() : setAiConsent(false))}
                />
              </View>
              <LinkRow
                title={t('Always at home')}
                note={
                  settings.staples.length
                    ? commas(settings.staples.map((s) => t(s)))
                    : t('Nothing skipped on grocery lists')
                }
                onPress={() => router.navigate('/groceries')}
              />
            </View>

            <View style={{ gap: 0 }}>
              <Display fit size={22} style={{ marginBottom: 6 }}>
                {rich(t('Health *& legal*'), (s) => (
                  <Italic>{s}</Italic>
                ))}
              </Display>
              {settings.healthConsentAt ? (
                <LinkRow
                  title={t('Health data')}
                  note={t('Calorie and water tracking allowed since {date}. Tap to withdraw.', {
                    date: date(settings.healthConsentAt, { month: 'short', day: 'numeric', year: 'numeric' }),
                  })}
                  onPress={confirmWithdraw}
                />
              ) : (
                <LinkRow
                  title={t('Health data')}
                  note={t('Not shared. Calorie and water tracking ask first.')}
                  onPress={() => Linking.openURL(`${PRIVACY_URL}#health`)}
                />
              )}
              <LinkRow
                title={t('Worried about your eating?')}
                note={t('You can turn off calorie tracking above. Support: NEDA (US) and NEDIC (Canada).')}
                onPress={openEatingSupport}
              />
              <LinkRow
                title={t('Terms of Use')}
                note="dinnershelf.com/terms"
                onPress={() => Linking.openURL(TERMS_URL)}
              />
              <LinkRow
                title={t('Privacy Policy')}
                note="dinnershelf.com/privacy"
                onPress={() => Linking.openURL(PRIVACY_URL)}
              />
              <LinkRow
                title={t('Consumer Health Data')}
                note="dinnershelf.com/health-data"
                onPress={() => Linking.openURL(HEALTH_DATA_URL)}
              />
              <LinkRow
                title={t('Creators & copyright')}
                note={t('Remove, credit or claim a recipe')}
                onPress={() => Linking.openURL(CREATORS_URL)}
              />
            </View>

            <View style={{ gap: 10 }}>
              <Display fit size={22}>
                {t('Account')}
              </Display>
              {account ? (
                <>
                  <Text style={type.small}>{signedInText(account.email, account.hasApple)}</Text>
                  <View style={styles.row}>
                    <Text style={[type.body, { flex: 1, fontSize: 14 }]}>
                      {syncing
                        ? t('Syncing…')
                        : (syncError ??
                          (pending > 0
                            ? tn(pending, '{n} change waiting to sync', '{n} changes waiting to sync')
                            : synced
                              ? syncedText(synced)
                              : t('Not synced yet')))}
                    </Text>
                    <Pressable accessibilityRole="button" hitSlop={8} onPress={syncAgain} disabled={syncing}>
                      <Line style={type.link}>{t('Sync now')}</Line>
                    </Pressable>
                  </View>
                  <SecondaryButton label={t('Sign out')} onPress={() => signOut(db).catch(fail)} />
                  <Pressable
                    accessibilityRole="button"
                    onPress={confirmDelete}
                    hitSlop={6}
                    style={{ alignSelf: 'center' }}
                  >
                    <Line style={[type.link, { color: color.accent, lineHeight: 32 }]}>{t('Delete account')}</Line>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={type.small}>
                    {t('Sign in to back up your recipes and use them on your other devices.')}
                  </Text>
                  <AppleButton onPress={apple} />
                  <GoogleButton onPress={google} />
                  <SecondaryButton label={t('Continue with email')} onPress={() => router.push('/account/email')} />
                </>
              )}
            </View>
            {ai.sheet}
            {health.sheet}
          </>
        }
      />
      <PageBar label={t('Back to library')} center={side ? undefined : <Eyebrow>{t('Profile')}</Eyebrow>} />
    </View>
  );
}

function syncedText(iso: string): string {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return t('Backed up · synced just now');
  if (min < 60) return t('Backed up · synced {n} min ago', { n: min });
  const h = Math.round(min / 60);
  return h < 24
    ? t('Backed up · synced {n} h ago', { n: h })
    : t('Backed up · synced {date}', { date: date(iso, { month: 'short', day: 'numeric' }) });
}

function signedInText(email: string | null, apple: boolean): string {
  if (email) return apple ? t('Signed in as {email} with Apple.', { email }) : t('Signed in as {email}.', { email });
  return apple ? t('Signed in with Apple.') : t('Signed in.');
}

function renewalText(plan: Plan, day: string): string {
  if (plan.interval === 'month')
    return plan.cancelAtPeriodEnd ? t('Monthly. Ends {day}.', { day }) : t('Monthly. Renews {day}.', { day });
  return plan.cancelAtPeriodEnd ? t('Ends {day}.', { day }) : t('Renews {day}.', { day });
}

const NO_ALLERGEN: Record<Allergen, string> = {
  peanuts: t('No peanuts'),
  tree_nuts: t('No tree nuts'),
  gluten: t('No gluten'),
  dairy: t('No dairy'),
  eggs: t('No eggs'),
  shellfish: t('No shellfish'),
  soy: t('No soy'),
  sesame: t('No sesame'),
};

function LinkRow({ title, note, onPress }: { title: string; note: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.linkRow}>
      <View style={{ flex: 1, gap: 1 }}>
        <Line style={type.bodyMedium}>{title}</Line>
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
