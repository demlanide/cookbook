import { Button as SwiftButton, Host } from '@expo/ui/swift-ui';
import { buttonBorderShape, buttonStyle, controlSize, labelStyle } from '@expo/ui/swift-ui/modifiers';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppleButton } from '@/components/apple-button';
import { GoogleButton } from '@/components/google-button';
import { Check, Close } from '@/components/icons';
import { CircleButton, Display, Italic, PrimaryButton, SecondaryButton } from '@/components/ui';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { signInWithApple, signInWithGoogle } from '@/lib/account';
import { PRICE, scheduleTrialReminder, startCheckout, useCanBuy, type BillingPlan } from '@/lib/billing';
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

/** Dinner Shelf Premium. Payment happens on Stripe's page in a browser sheet, then comes back here. */
export default function PaywallScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const settings = useDbQuery(getSettings, []);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<BillingPlan>('year');
  const yearly = choice === 'year';
  const [restoreNote, setRestoreNote] = useState<string | null>(null);
  const signedIn = !!settings?.account;
  // Android sells Premium only where Google Play's external links program allows it (US).
  const canBuy = useCanBuy();
  const compact = useCompact();
  // Signed out, the sign-in buttons follow the plans in the scroll: pinned, they'd cover them.
  const inline = !signedIn;
  const android = Platform.OS === 'android';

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
      if ((await startCheckout(choice)) && !(await afterPurchase())) {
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
      {signedIn && canBuy === false ? (
        <SecondaryButton label="Restore Premium" onPress={restore} />
      ) : signedIn ? (
        <PrimaryButton
          label={busy ? 'Opening checkout…' : yearly ? 'Start free trial' : `Subscribe for ${PRICE.month}/month`}
          onPress={buy}
          disabled={busy || canBuy !== true}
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
      {canBuy !== false && (
        <Text style={[type.small, { textAlign: 'center', lineHeight: 18 }]}>
          {yearly
            ? `Free for ${PRICE.trialDays} days, then ${PRICE.year}/year. Paid securely with Stripe. Cancel anytime in Profile › Cancel subscription before the trial ends.`
            : `${PRICE.month} a month from today. Paid securely with Stripe. Cancel anytime in Profile › Cancel subscription.`}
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
      <ScrollView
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
        {/* Room for the close button pinned over the scroll's top-right corner. */}
        <View style={{ height: 32 }} />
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

        {yearly && (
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
        )}

        {canBuy === false ? (
          <View style={styles.unavailable}>
            <Text style={[type.body, { textAlign: 'center' }]}>Premium can’t be bought in this app right now.</Text>
            <Text style={[type.small, { textAlign: 'center', lineHeight: 18 }]}>
              Already have Premium? Sign in with that account and it’s on here too.
            </Text>
          </View>
        ) : (
          <View accessibilityRole="radiogroup" style={{ gap: 12, marginTop: 6 }}>
            <PlanCard
              selected={yearly}
              onPress={() => setChoice('year')}
              badge={`${PRICE.trialDays}-DAY FREE TRIAL`}
              name="Annual"
              note={`${PRICE.yearPerMonth} / month, billed yearly`}
              price={PRICE.year}
              per="per year"
            />
            <PlanCard
              selected={!yearly}
              onPress={() => setChoice('month')}
              name="Monthly"
              note="Billed every month, no trial"
              price={PRICE.month}
              per="per month"
            />
          </View>
        )}
        {inline && footer}
      </ScrollView>
      <View style={styles.close}>
        {Platform.OS === 'ios' ? (
          // The system close button (iOS 26): the same × as Apple's own sheets.
          <Host matchContents>
            <SwiftButton
              role="close"
              systemImage="xmark"
              label="Close"
              onPress={() => router.back()}
              modifiers={[
                buttonStyle('glass'),
                buttonBorderShape('circle'),
                labelStyle('iconOnly'),
                controlSize('large'),
              ]}
            />
          </Host>
        ) : (
          <CircleButton onPress={() => router.back()} accessibilityLabel="Close" style={{ width: 40, height: 40 }}>
            <Close size={14} />
          </CircleButton>
        )}
      </View>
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
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.ink },
  screen: { flex: 1, backgroundColor: color.bg },
  // Measured from the scroll's padded content: level with the title, off the right edge.
  close: { position: 'absolute', top: 12, right: 14 },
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
