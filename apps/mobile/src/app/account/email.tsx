import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Close } from '@/components/icons';
import { CircleButton, Display, Eyebrow, Italic, PrimaryButton } from '@/components/ui';
import { requestEmailCode, verifyEmailCode } from '@/lib/account';
import { OfflineError } from '@/lib/api';
import { color, font, space, type } from '@/theme';

/** Sign in with a 6-digit code sent by email. No passwords. */
export default function EmailSignInScreen() {
  const { next } = useLocalSearchParams<{ next?: 'onboarding' }>();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(
        err instanceof OfflineError ? 'Can’t reach Dinner Shelf. Check your connection.' : (err as Error).message,
      );
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      const sent = await requestEmailCode(email);
      setSentTo(sent.email);
      // Development server without email: the code comes back with the answer, so fill it in.
      if (sent.devCode) {
        setCode(sent.devCode);
        await verifyWith(sent.email, sent.devCode);
      }
    });
  const verifyWith = async (to: string, c: string) => {
    await verifyEmailCode(db, to, c);
    if (next === 'onboarding') router.replace('/onboarding/diet');
    else router.back();
  };
  const verify = (c: string) => run(() => verifyWith(sentTo!, c));

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Eyebrow>Sign in</Eyebrow>
          <CircleButton onPress={() => router.back()} accessibilityLabel="Close">
            <Close size={14} />
          </CircleButton>
        </View>

        {!sentTo ? (
          <>
            <Display size={36}>
              Continue with <Italic>email</Italic>
            </Display>
            <Text style={styles.note}>We send you a 6-digit code. No password to remember.</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              onSubmitEditing={send}
              placeholder="you@example.com"
              placeholderTextColor={color.muted}
              accessibilityLabel="Email"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              autoFocus
              returnKeyType="send"
              style={styles.input}
            />
          </>
        ) : (
          <>
            <Display size={36}>
              Check your <Italic>inbox</Italic>
            </Display>
            <Text style={styles.note}>Enter the code we sent to {sentTo}. It works for 10 minutes.</Text>
            <TextInput
              value={code}
              onChangeText={(t) => {
                const digits = t.replace(/\D/g, '').slice(0, 6);
                setCode(digits);
                if (digits.length === 6) verify(digits);
              }}
              placeholder="000000"
              placeholderTextColor={color.borderStrong}
              accessibilityLabel="6-digit code"
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              autoFocus
              style={[styles.input, styles.code]}
            />
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => (setSentTo(null), setCode(''))}>
              <Text style={type.link}>Use a different email or send a new code</Text>
            </Pressable>
          </>
        )}
        {error && (
          <Text accessibilityRole="alert" style={[type.body, { color: color.accent, fontSize: 14 }]}>
            {error}
          </Text>
        )}
      </ScrollView>
      <View style={{ paddingHorizontal: space.gutter, paddingBottom: Math.max(insets.bottom, 20) + 8 }}>
        {!sentTo ? (
          <PrimaryButton
            label={busy ? 'Sending…' : 'Send code'}
            onPress={send}
            disabled={busy || !email.includes('@')}
            style={(busy || !email.includes('@')) && { opacity: 0.4 }}
          />
        ) : (
          <PrimaryButton
            label={busy ? 'Checking…' : 'Sign in'}
            onPress={() => verify(code)}
            disabled={busy || code.length !== 6}
            style={(busy || code.length !== 6) && { opacity: 0.4 }}
          />
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.gutter, paddingTop: 20, gap: 16 },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  note: { fontFamily: font.body, fontSize: 14, lineHeight: 21, color: color.muted },
  input: {
    height: 54,
    paddingHorizontal: 18,
    borderRadius: 27,
    backgroundColor: color.surface,
    fontFamily: font.body,
    fontSize: 16,
    color: color.ink,
  },
  code: { fontFamily: font.semibold, fontSize: 24, letterSpacing: 8, textAlign: 'center' },
});
