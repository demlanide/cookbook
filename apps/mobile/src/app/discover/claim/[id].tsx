import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SOURCE_LABEL, type CreatorRequestAction } from '@dinnershelf/shared';

import { DiscoverArt } from '@/components/discover-cards';
import { Check } from '@/components/icons';
import { Display, Eyebrow, Italic, PrimaryButton } from '@/components/ui';
import { CREATORS_EMAIL } from '@/lib/config';
import { fetchRecipe, sendCreatorRequest, useRemote } from '@/lib/discover';
import { color, font, space, type } from '@/theme';

const OPTIONS: [CreatorRequestAction, string, string][] = [
  [
    'remove',
    'Remove it from Discover',
    'We hide it within 24 hours of confirming. People who saved it for themselves keep their copy.',
  ],
  ['fix', 'Keep it, fix the credit', 'Wrong handle, or you want people sent to your site or shop.'],
  ['claim', 'Keep it, it’s mine', 'Get a creator badge on all your recipes in Discover.'],
];

/** "Is this your recipe?": creators can have a recipe removed, the credit fixed, or claim their recipes. */
export default function CreatorClaimScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const recipe = useRemote(() => fetchRecipe(id), [id]);
  const [action, setAction] = useState<CreatorRequestAction>('remove');
  const [creditTo, setCreditTo] = useState('');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = recipe.data;
  const handle = r?.creator ?? 'the account that posted it';
  const platform = r ? SOURCE_LABEL[r.platform] : '';
  const ready = email.includes('@') && (action !== 'fix' || creditTo.trim().length > 1);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendCreatorRequest(id, {
        action,
        creditTo: action === 'fix' ? creditTo.trim() : null,
        email: email.trim(),
      });
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const done: Record<CreatorRequestAction, [string, string]> = {
    remove: [
      'Request sent',
      `We’ll send a code by DM to ${handle}. Once you confirm it, the recipe is gone from Discover within 24 hours. We reply to your email either way.`,
    ],
    fix: ['Thanks, we’ll fix it', `Once you confirm the code we DM to ${handle}, the new credit shows on this recipe.`],
    claim: [
      'Almost there',
      `Confirm the code we DM to ${handle} and your creator badge appears on all your recipes in Discover.`,
    ],
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.back()}>
            <Text style={[type.link, { fontSize: 15 }]}>Close</Text>
          </Pressable>
          <Eyebrow>For creators</Eyebrow>
          <View style={{ width: 44 }} />
        </View>
        <Display size={36}>
          Is this <Italic>your recipe?</Italic>
        </Display>
        {r && (
          <View style={styles.recipe}>
            <DiscoverArt card={r} style={styles.thumb} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.title} numberOfLines={1}>
                {r.title}
              </Text>
              <Text style={type.small}>
                Credited to {handle} · {platform}{' '}
                {['tiktok', 'instagram', 'youtube'].includes(r.platform) ? 'post' : 'page'}
              </Text>
            </View>
          </View>
        )}

        {!sent ? (
          <>
            <View accessibilityRole="radiogroup" accessibilityLabel="What would you like to do" style={{ gap: 8 }}>
              {OPTIONS.map(([key, label, note]) => {
                const on = key === action;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    onPress={() => setAction(key)}
                    style={[styles.option, { borderWidth: on ? 1.5 : 1, borderColor: on ? color.ink : color.border }]}
                  >
                    <View
                      style={[
                        styles.dot,
                        { borderWidth: on ? 6 : 1.5, borderColor: on ? color.ink : color.borderStrong },
                      ]}
                    />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={type.bodyMedium}>{label}</Text>
                      <Text style={[type.small, { lineHeight: 17 }]}>{note}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
            {action === 'fix' && (
              <View style={{ gap: 6 }}>
                <Eyebrow>Credit it to</Eyebrow>
                <TextInput
                  value={creditTo}
                  onChangeText={setCreditTo}
                  placeholder="@handle or link to your site"
                  placeholderTextColor={color.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="Credit it to"
                  style={styles.input}
                />
              </View>
            )}
            <View style={{ gap: 6 }}>
              <Eyebrow>Your email</Eyebrow>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="So we can reply"
                placeholderTextColor={color.muted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                accessibilityLabel="Your email"
                style={styles.input}
              />
              <Text style={[type.small, { lineHeight: 17 }]}>
                To confirm it’s you, we send a code by DM to {handle}
                {platform && r?.creator ? ` on ${platform}` : ''}.
              </Text>
            </View>
            {error && (
              <Text accessibilityRole="alert" style={[type.body, { color: color.accent, fontSize: 14 }]}>
                {error}
              </Text>
            )}
          </>
        ) : (
          <View accessibilityRole="alert" style={styles.sent}>
            <View style={styles.check}>
              <Check size={16} color={color.onInk} />
            </View>
            <Display size={26}>{done[action][0]}</Display>
            <Text style={[type.body, { fontSize: 14, lineHeight: 21, color: color.body }]}>{done[action][1]}</Text>
          </View>
        )}
      </ScrollView>
      <View
        style={{
          paddingHorizontal: space.gutter,
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 20) + 8,
          gap: 10,
        }}
      >
        {!sent ? (
          <PrimaryButton
            label={
              busy
                ? 'Sending…'
                : action === 'remove'
                  ? 'Ask to remove'
                  : action === 'fix'
                    ? 'Send correction'
                    : 'Claim my recipes'
            }
            onPress={send}
            disabled={!ready || busy}
            style={(!ready || busy) && { opacity: 0.4 }}
          />
        ) : (
          <PrimaryButton label="Back to Discover" onPress={() => router.back()} />
        )}
        <Text style={[type.small, { textAlign: 'center' }]}>
          Not the creator but something’s wrong? Write to{' '}
          <Text style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(`mailto:${CREATORS_EMAIL}`)}>
            {CREATORS_EMAIL}
          </Text>
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.gutter, paddingTop: 20, paddingBottom: 24, gap: 16 },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recipe: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 8,
    paddingRight: 14,
    borderRadius: 30,
    backgroundColor: color.surface,
  },
  thumb: { width: 44, height: 44, borderRadius: 22 },
  title: { fontFamily: font.display, fontSize: 16, color: color.ink },
  option: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
  },
  dot: { width: 20, height: 20, borderRadius: 10, marginTop: 1 },
  input: {
    height: 50,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: color.border,
    fontFamily: font.body,
    fontSize: 16,
    color: color.ink,
  },
  sent: { padding: 20, borderRadius: 24, backgroundColor: color.surface, gap: 10 },
  check: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: color.mark,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
