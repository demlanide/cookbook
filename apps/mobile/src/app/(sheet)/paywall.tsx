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
import { signInWithApple, signInWithGoogle } from '@/lib/account';
import { buyPremium, restoreApple, scheduleTrialReminder, useOffer, type BillingPlan } from '@/lib/billing';
import { PRIVACY_URL, TERMS_URL } from '@/lib/config';
import { useCompact } from '@/lib/screen';
import { fetchPlan } from '@/lib/plan';
import { color, font, type } from '@/theme';

const PERKS = [
  'Unlimited imports from TikTok, Instagram, YouTube and any site',
  'Log food from a photo or a few words',
  'Calories counted for the recipes you type in',
  'Meals, groceries and Discover stay free for everyone',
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
  // Signed out, the sign-in buttons follow the plans in the scroll: pinned, they'd cover them.
  const inline = !signedIn;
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
        Alert.alert('Waiting for approval', 'Premium turns on by itself once the purchase is approved.');
      if (outcome === 'done' && !(await afterPurchase())) {
        // Stripe's webhook can lag the return by a moment.
        setTimeout(afterPurchase, 2500);
      }
    } catch (err) {
      Alert.alert('The purchase didn’t go through', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!signedIn) return setRestoreNote('Sign in with the account you subscribed with');
    if (await afterPurchase()) return;
    try {
      if (byApple) await restoreApple();
    } catch (err) {
      return setRestoreNote((err as Error).message);
    }
    if (!(await afterPurchase())) setRestoreNote('No subscription on this account');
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
        <SecondaryButton label="Restore Premium" onPress={restore} />
      ) : signedIn ? (
        <PrimaryButton
          label={
            busy
              ? 'One moment…'
              : !offer
                ? 'Premium'
                : !yearly
                  ? `Subscribe for ${offer.month}/month`
                  : trialDays
                    ? 'Start free trial'
                    : `Subscribe for ${offer.year}/year`
          }
          onPress={buy}
          disabled={busy || !offer}
          style={{ height: 58, borderRadius: 29 }}
        />
      ) : (
        <>
          <Text style={[type.small, { textAlign: 'center' }]}>
            Sign in first, so Premium works on all your devices.
          </Text>
          <AppleButton
            onPress={() => signInWithApple(db).catch((e) => Alert.alert('Sign in didn’t work', (e as Error).message))}
          />
          <GoogleButton
            onPress={() => signInWithGoogle(db).catch((e) => Alert.alert('Sign in didn’t work', (e as Error).message))}
          />
          <SecondaryButton label="Continue with email" onPress={() => router.push('/account/email')} />
        </>
      )}
      {offer && (
        <Text style={[type.small, { textAlign: 'center', lineHeight: 18 }]}>
          {yearly
            ? trialDays
              ? `Free for ${trialDays} days, then ${offer.year}/year. `
              : `${offer.year} a year from today. `
            : `${offer.month} a month from today. `}
          {byApple
            ? 'Charged to your Apple Account and renews by itself until you cancel, at least a day before the period ends, in Profile › Manage subscription.'
            : 'Paid securely with Stripe. Cancel anytime in Profile › Cancel subscription.'}
          {android ? ' You’ll pay on Stripe’s secure checkout page, outside Google Play.' : ''}
        </Text>
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 20 }}>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={restore}>
          <Text style={styles.footLink}>{restoreNote ?? 'Restore'}</Text>
        </Pressable>
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => Linking.openURL(TERMS_URL)}>
          <Text style={styles.footLink}>Terms</Text>
        </Pressable>
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => Linking.openURL(PRIVACY_URL)}>
          <Text style={styles.footLink}>Privacy</Text>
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
        {/* Room for the button pinned over the scroll's top corner. */}
        <View style={{ height: 44 }} />
        <View style={{ gap: 8 }}>
          <Text style={[type.source, { fontSize: 11 }]}>Dinner Shelf Premium</Text>
          <Display size={46}>
            Cook more.{'\n'}
            <Italic>Scroll less.</Italic>
          </Display>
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
          <View accessibilityLabel="How your free trial works" style={{ flexDirection: 'row', gap: 10 }}>
            {[
              ['Today', 'Full access, free', true],
              [`Day ${trialDays - 2}`, 'Reminder before it ends', false],
              [`Day ${trialDays}`, `${offer.year} for 1 year`, false],
            ].map(([t, note, on]) => (
              <View key={String(t)} style={[styles.step, { borderTopColor: on ? color.ink : color.border }]}>
                <Text style={styles.stepTitle}>{t}</Text>
                <Text style={[type.small, { lineHeight: 16 }]}>{note}</Text>
              </View>
            ))}
          </View>
        )}

        {offer === null ? (
          <View style={styles.unavailable}>
            <Text style={[type.body, { textAlign: 'center' }]}>Premium can’t be bought in this app right now.</Text>
            <Text style={[type.small, { textAlign: 'center', lineHeight: 18 }]}>
              Already have Premium? Sign in with that account and it’s on here too.
            </Text>
          </View>
        ) : !offer ? null : (
          <View accessibilityRole="radiogroup" style={{ gap: 12, marginTop: 6 }}>
            <PlanCard
              selected={yearly}
              onPress={() => setChoice('year')}
              badge={trialDays ? `${trialDays}-DAY FREE TRIAL` : undefined}
              name="Annual"
              note={`${offer.yearPerMonth} / month, billed yearly`}
              price={offer.year}
              per="per year"
            />
            <PlanCard
              selected={!yearly}
              onPress={() => setChoice('month')}
              name="Monthly"
              note="Billed every month, no trial"
              price={offer.month}
              per="per month"
            />
          </View>
        )}
        {inline && footer}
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
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: p.selected }}
      accessibilityLabel={`${p.name}, ${p.price} ${p.per}`}
      onPress={p.onPress}
      style={[styles.planCard, !p.selected && { borderColor: color.border, borderWidth: 1 }]}
    >
      {p.badge ? (
        <View style={[styles.badge, !p.selected && { backgroundColor: color.muted }]}>
          <Text style={styles.badgeText}>{p.badge}</Text>
        </View>
      ) : null}
      <View style={[styles.radio, p.selected && { borderColor: color.ink }]}>
        {p.selected ? <View style={styles.radioDot} /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: font.semibold, fontSize: 16, color: color.ink }}>{p.name}</Text>
        <Text style={[type.small, { fontSize: 13 }]}>{p.note}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {/* Bodoni's digits sit high in the line box: a tight line height cuts their tops off. */}
        <Text style={{ fontFamily: font.display, fontSize: 30, lineHeight: 42, color: color.ink }}>{p.price}</Text>
        <Text style={[type.small, { fontSize: 11 }]}>{p.per}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
