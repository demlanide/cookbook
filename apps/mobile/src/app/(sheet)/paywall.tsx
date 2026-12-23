import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppleButton } from '@/components/apple-button';
import { GoogleButton } from '@/components/google-button';
import { Check } from '@/components/icons';
import { BarFade, ModalBar } from '@/components/modal';
import { Display, Italic, PrimaryButton, SecondaryButton } from '@/components/ui';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { gap, rich, t, tn } from '@/i18n';
import { signInWithApple, signInWithGoogle } from '@/lib/account';
import { buyPremium, restoreApple, scheduleTrialReminder, useOffer, type BillingPlan } from '@/lib/billing';
import { PRIVACY_URL, TERMS_URL } from '@/lib/config';
import { useCompact, useScreen } from '@/lib/screen';
import { fetchPlan } from '@/lib/plan';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

const PERKS = [
  t('Unlimited imports from TikTok, Instagram, YouTube and any site'),
  t('Log food from a photo or a few words'),
  t('Calories counted for the recipes you type in'),
  t('Meals, groceries and Discover stay free for everyone'),
];

/** Dinner Shelf Premium: paid on Stripe's page in the US, through Apple in every other App Store. */
export default function PaywallScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const settings = useDbQuery(getSettings, []);
  const [scrolled, setScrolled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<BillingPlan>('year');
  const yearly = choice === 'year';
  const [restoreNote, setRestoreNote] = useState<string | null>(null);
  const signedIn = !!settings?.account;
  // Undefined while the store answers; null where Premium can't be bought.
  const offer = useOffer();
  const byApple = offer?.seller === 'apple';
  const trialDays = offer?.trialDays ?? 0;
  const compact = useCompact();
  // iPhone Duo open wide: a sheet broad but short. What you get on the left, what to press on the right.
  const { broad, page } = useScreen();
  const split = broad && compact;
  const half = split && { width: (page - 48 - 24) / 2 };
  // Signed out, the sign-in buttons follow the plans in the scroll: pinned, they'd cover them.
  const inline = !signedIn || split;
  const android = Platform.OS === 'android';

  const afterPurchase = async () => {
    const plan = await fetchPlan();
    if (plan?.premium) {
      if (plan.status === 'trialing' && plan.trialEnd) scheduleTrialReminder(plan.trialEnd, offer?.year ?? '');
      router.replace({
        pathname: '/premium',
        params: { trialEnd: plan.status === 'trialing' ? (plan.trialEnd ?? '') : '', price: offer?.year ?? '' },
      });
      return true;
    }
    return false;
  };

  const buy = async () => {
    if (!offer || !settings?.account) return;
    setBusy(true);
    try {
      const outcome = await buyPremium(offer, choice, settings.account.id);
      if (outcome === 'pending')
        Alert.alert(t('Waiting for approval'), t('Premium turns on by itself once the purchase is approved.'));
      if (outcome === 'done' && !(await afterPurchase())) {
        // Stripe's webhook can lag the return by a moment.
        setTimeout(afterPurchase, 2500);
      }
    } catch (err) {
      Alert.alert(t('The purchase didn’t go through'), (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!signedIn) return setRestoreNote(t('Sign in with the account you subscribed with'));
    if (await afterPurchase()) return;
    try {
      if (byApple) await restoreApple();
    } catch (err) {
      return setRestoreNote((err as Error).message);
    }
    if (!(await afterPurchase())) setRestoreNote(t('No subscription on this account'));
  };

  // Sign-in or buy, the price terms and links. Pinned under the scroll on tall screens; on short
  // ones (and iPhone apps on iPad) it scrolls with the rest so the plans stay visible.
  const footer = (
    <View
      style={{
        paddingHorizontal: inline ? 0 : 24,
        paddingBottom: inline ? 0 : Math.max(insets.bottom, 20) + 4,
        gap: 12,
      }}
    >
      {signedIn && offer === null ? (
        <SecondaryButton label={t('Restore Premium')} onPress={restore} />
      ) : signedIn ? (
        <PrimaryButton
          label={
            busy
              ? t('One moment…')
              : !offer
                ? t('Premium')
                : !yearly
                  ? t('Subscribe for {price}/month', { price: offer.month })
                  : trialDays
                    ? t('Start free trial')
                    : t('Subscribe for {price}/year', { price: offer.year })
          }
          onPress={buy}
          disabled={busy || !offer}
          style={{ height: 58, borderRadius: 29 }}
        />
      ) : (
        <>
          <Text style={[type.small, { textAlign: 'center' }]}>
            {t('Sign in first, so Premium works on all your devices.')}
          </Text>
          <AppleButton
            onPress={() =>
              signInWithApple(db).catch((e) => Alert.alert(t('Sign in didn’t work'), (e as Error).message))
            }
          />
          <GoogleButton
            onPress={() =>
              signInWithGoogle(db).catch((e) => Alert.alert(t('Sign in didn’t work'), (e as Error).message))
            }
          />
          <SecondaryButton label={t('Continue with email')} onPress={() => router.push('/account/email')} />
        </>
      )}
      {offer && (
        <Text style={[type.small, { textAlign: 'center', lineHeight: 18 }]}>
          {[
            yearly
              ? trialDays
                ? tn(trialDays, 'Free for {n} day, then {price}/year.', 'Free for {n} days, then {price}/year.', {
                    price: offer.year,
                  })
                : t('{price} a year from today.', { price: offer.year })
              : t('{price} a month from today.', { price: offer.month }),
            byApple
              ? t(
                  'Charged to your Apple Account and renews by itself until you cancel, at least a day before the period ends, in Profile › Manage subscription.',
                )
              : t('Paid securely with Stripe. Cancel anytime in Profile › Cancel subscription.'),
            ...(android ? [t('You’ll pay on Stripe’s secure checkout page, outside Google Play.')] : []),
          ].join(gap)}
        </Text>
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 20 }}>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={restore}>
          <Line style={styles.footLink}>{restoreNote ?? t('Restore')}</Line>
        </Pressable>
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => Linking.openURL(TERMS_URL)}>
          <Line style={styles.footLink}>{t('Terms')}</Line>
        </Pressable>
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => Linking.openURL(PRIVACY_URL)}>
          <Line style={styles.footLink}>{t('Privacy')}</Line>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      <ModalBar />
      <ScrollView
        onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > 12)}
        scrollEventThrottle={32}
        contentContainerStyle={{
          paddingTop: 8,
          paddingHorizontal: 24,
          paddingBottom: inline ? Math.max(insets.bottom, 20) + 4 : 24,
          gap: 20,
        }}
      >
        {/* In the scroll, so the arches leave with the title instead of sitting over the perks. */}
        {!compact && (
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.art}>
            <View style={[styles.arch, { width: 70, height: 110, backgroundColor: '#8E9A7E' }]} />
            <View style={[styles.arch, { width: 90, height: 150, backgroundColor: '#C98F6B' }]} />
          </View>
        )}
        <View style={split ? styles.columns : styles.column}>
          <View style={[styles.column, half]}>
            {/* Room for the button pinned over the scroll's top corner. */}
            <View style={{ height: 44 }} />
            <View style={{ gap: 8 }}>
              <Line style={[type.source, { fontSize: 11 }]}>{t('Dinner Shelf Premium')}</Line>
              {/* A line each, clear of the arches: long words get smaller letters instead of a third line. */}
              <View accessible accessibilityRole="header" style={{ maxWidth: '73%' }}>
                {t('Cook more.\n*Scroll less.*')
                  .split('\n')
                  .map((line) => (
                    <Display key={line} size={46} fit>
                      {rich(line, (s) => (
                        <Italic>{s}</Italic>
                      ))}
                    </Display>
                  ))}
              </View>
            </View>

            <View>
              {PERKS.map((p) => (
                <View key={p} style={styles.perk}>
                  <View style={styles.perkDot}>
                    <Check size={11} color={color.onInk} strokeWidth={3} />
                  </View>
                  <Text style={[type.body, { flex: 1 }]}>{p}</Text>
                </View>
              ))}
            </View>

            {offer && yearly && trialDays > 2 && (
              <View accessibilityLabel={t('How your free trial works')} style={{ flexDirection: 'row', gap: 10 }}>
                {[
                  [t('Today'), t('Full access, free'), true],
                  [t('Day {n}', { n: trialDays - 2 }), t('Reminder before it ends'), false, 2],
                  [t('Day {n}', { n: trialDays }), t('{price} for 1 year', { price: offer.year }), false],
                ].map(([day, note, on, lines]) => (
                  <View key={String(day)} style={[styles.step, { borderTopColor: on ? color.ink : color.border }]}>
                    <Line style={styles.stepTitle}>{day}</Line>
                    <Line numberOfLines={lines ? 2 : 1} style={[type.small, { lineHeight: 16 }]}>
                      {note}
                    </Line>
                  </View>
                ))}
              </View>
            )}
          </View>
          <View style={[styles.column, half, split && { paddingTop: 64 }]}>
            {offer === null ? (
              <View style={styles.unavailable}>
                <Text style={[type.body, { textAlign: 'center' }]}>
                  {t('Premium can’t be bought in this app right now.')}
                </Text>
                <Text style={[type.small, { textAlign: 'center', lineHeight: 18 }]}>
                  {t('Already have Premium? Sign in with that account and it’s on here too.')}
                </Text>
              </View>
            ) : !offer ? null : (
              <View accessibilityRole="radiogroup" style={{ gap: 12, marginTop: 6 }}>
                <PlanCard
                  selected={yearly}
                  onPress={() => setChoice('year')}
                  badge={trialDays ? tn(trialDays, '{n}-DAY FREE TRIAL', '{n}-DAY FREE TRIAL') : undefined}
                  name={t('Annual')}
                  note={t('{price} / month, billed yearly', { price: offer.yearPerMonth })}
                  price={offer.year}
                  a11y={t('Annual, {price} per year', { price: offer.year })}
                  per={t('per year')}
                />
                <PlanCard
                  selected={!yearly}
                  onPress={() => setChoice('month')}
                  name={t('Monthly')}
                  note={t('Billed every month, no trial')}
                  price={offer.month}
                  a11y={t('Monthly, {price} per month', { price: offer.month })}
                  per={t('per month')}
                />
              </View>
            )}
            {inline && footer}
          </View>
        </View>
      </ScrollView>
      {/* Only once there is something to go under it: at rest the arches reach the corner. */}
      {scrolled && <BarFade />}
      {!inline && footer}
    </View>
  );
}

function PlanCard(p: {
  selected: boolean;
  onPress: () => void;
  badge?: string;
  name: string;
  note: string;
  price: string;
  per: string;
  /** The whole card in one sentence, for VoiceOver. */
  a11y: string;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: p.selected }}
      accessibilityLabel={p.a11y}
      onPress={p.onPress}
      style={[styles.planCard, !p.selected && { borderColor: color.border, borderWidth: 1 }]}
    >
      {p.badge ? (
        <View style={[styles.badge, !p.selected && { backgroundColor: color.muted }]}>
          <Line style={styles.badgeText}>{p.badge}</Line>
        </View>
      ) : null}
      <View style={[styles.radio, p.selected && { borderColor: color.ink }]}>
        {p.selected ? <View style={styles.radioDot} /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Line style={{ fontFamily: font.semibold, fontSize: 16, color: color.ink }}>{p.name}</Line>
        <Line style={[type.small, { fontSize: 13 }]}>{p.note}</Line>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {/* Bodoni's digits sit high in the line box: a tight line height cuts their tops off. */}
        <Line style={{ fontFamily: font.display, fontSize: 30, lineHeight: 42, color: color.ink }}>{p.price}</Line>
        <Line style={[type.small, { fontSize: 11 }]}>{p.per}</Line>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: 24 },
  column: { gap: 20 },
  unavailable: { gap: 8, padding: 18, borderRadius: 20, backgroundColor: color.surface },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.mark },
  screen: { flex: 1, backgroundColor: color.bg },
  art: { position: 'absolute', top: 32, right: -54, flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
  arch: { borderTopLeftRadius: 45, borderTopRightRadius: 45, borderBottomLeftRadius: 8, borderBottomRightRadius: 8 },
  perk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  perkDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: color.mark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  step: { flex: 1, gap: 4, paddingTop: 10, borderTopWidth: 2 },
  stepTitle: {
    fontFamily: font.semibold,
    fontSize: 10,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
    color: color.ink,
  },
  planCard: {
    paddingVertical: 18,
    paddingHorizontal: 20,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: color.ink,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  badge: {
    position: 'absolute',
    top: -12,
    left: 18,
    height: 24,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: color.ink,
    justifyContent: 'center',
  },
  badgeText: { fontFamily: font.semibold, fontSize: 10, letterSpacing: 1.4, color: color.onInk },
  footLink: { fontFamily: font.body, fontSize: 12, color: color.muted, textDecorationLine: 'underline' },
});
