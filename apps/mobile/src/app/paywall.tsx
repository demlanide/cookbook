import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppleButton } from '@/components/apple-button';
import { Check, Close } from '@/components/icons';
import { CircleButton, Display, Italic, PrimaryButton, SecondaryButton } from '@/components/ui';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { signInWithApple } from '@/lib/account';
import { PRICE, scheduleTrialReminder, startCheckout } from '@/lib/billing';
import { PRIVACY_URL, TERMS_URL } from '@/lib/config';
import { fetchPlan } from '@/lib/plan';
import { color, font, type } from '@/theme';

const PERKS = [
  'Unlimited imports from TikTok, Instagram, YouTube and any site',
  'Log food from a photo or a few words',
  'Calories counted for the recipes you type in',
  'Meals, groceries and Discover stay free for everyone',
];

/** Dinner Shelf Premium. Payment happens on Stripe's page in a browser sheet, then comes back here. */
export default function PaywallScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const settings = useDbQuery(getSettings, []);
  const [busy, setBusy] = useState(false);
  const [restoreNote, setRestoreNote] = useState<string | null>(null);
  const signedIn = !!settings?.account;

  const afterPurchase = async () => {
    const plan = await fetchPlan();
    if (plan?.premium) {
      if (plan.status === 'trialing' && plan.trialEnd) scheduleTrialReminder(plan.trialEnd);
      router.replace({ pathname: '/premium', params: { trialEnd: plan.trialEnd ?? '' } });
      return true;
    }
    return false;
  };

  const buy = async () => {
    setBusy(true);
    try {
      if ((await startCheckout()) && !(await afterPurchase())) {
        // Stripe's webhook can lag the return by a moment.
        setTimeout(afterPurchase, 2500);
      }
    } catch (err) {
      Alert.alert('Checkout didn’t open', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!signedIn) return setRestoreNote('Sign in with the account you subscribed with');
    if (!(await afterPurchase())) setRestoreNote('No subscription on this account');
  };

  return (
    <View style={styles.screen}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.art}>
        <View style={[styles.arch, { width: 70, height: 110, backgroundColor: '#8E9A7E' }]} />
        <View style={[styles.arch, { width: 90, height: 150, backgroundColor: '#C98F6B' }]} />
      </View>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 24, paddingBottom: 24, gap: 20 }}
      >
        <CircleButton onPress={() => router.back()} accessibilityLabel="Close" style={{ width: 40, height: 40 }}>
          <Close size={14} />
        </CircleButton>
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

        <View accessibilityLabel="How your free trial works" style={{ flexDirection: 'row', gap: 10 }}>
          {[
            ['Today', 'Full access, free', true],
            [`Day ${PRICE.trialDays - 2}`, 'Reminder before it ends', false],
            [`Day ${PRICE.trialDays}`, `${PRICE.year} for 1 year`, false],
          ].map(([t, note, on]) => (
            <View key={String(t)} style={[styles.step, { borderTopColor: on ? color.ink : color.border }]}>
              <Text style={styles.stepTitle}>{t}</Text>
              <Text style={[type.small, { lineHeight: 16 }]}>{note}</Text>
            </View>
          ))}
        </View>

        <View style={styles.planCard}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{PRICE.trialDays}-DAY FREE TRIAL</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontFamily: font.semibold, fontSize: 16, color: color.ink }}>Annual</Text>
            <Text style={[type.small, { fontSize: 13 }]}>{PRICE.month} / month, billed yearly</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: font.display, fontSize: 30, lineHeight: 34, color: color.ink }}>
              {PRICE.year}
            </Text>
            <Text style={[type.small, { fontSize: 11 }]}>per year</Text>
          </View>
        </View>
      </ScrollView>

      <View style={{ paddingHorizontal: 24, paddingBottom: Math.max(insets.bottom, 20) + 4, gap: 12 }}>
        {signedIn ? (
          <PrimaryButton
            label={busy ? 'Opening checkout…' : 'Start free trial'}
            onPress={buy}
            disabled={busy}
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
            <SecondaryButton label="Continue with email" onPress={() => router.push('/account/email')} />
          </>
        )}
        <Text style={[type.small, { textAlign: 'center', lineHeight: 18 }]}>
          Free for {PRICE.trialDays} days, then {PRICE.year}/year. Paid securely with Stripe. Cancel anytime in Profile
          › Cancel subscription before the trial ends.
        </Text>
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
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  art: { position: 'absolute', top: 40, right: -30, flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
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
    backgroundColor: color.ink,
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
    marginTop: 6,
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
