import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ModalBar, ModalFooter, ModalScroll } from '@/components/modal';
import { Display, Italic, PrimaryButton } from '@/components/ui';
import { rich, t } from '@/i18n';
import { requestEmailCode, verifyEmailCode } from '@/lib/account';
import { OfflineError } from '@/lib/api';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

/** Sign in with a 6-digit code sent by email. No passwords. */
export default function EmailSignInScreen() {
  const { next } = useLocalSearchParams<{ next?: 'onboarding' }>();
  const db = useSQLiteContext();
  const [foot, setFoot] = useState(100);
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
        err instanceof OfflineError ? t('Can’t reach Dinner Shelf. Check your connection.') : (err as Error).message,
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
      <ModalBar />
      {/* The padding for the keyboard doesn't move what's pinned to the bottom, so that is one level deeper. */}
      <View style={{ flex: 1 }}>
        <ModalScroll under={foot} contentContainerStyle={{ gap: 16 }}>
          {!sentTo ? (
            <>
              <Display size={36} fit>
                {rich(t('Continue with *email*'), (s) => (
                  <Italic>{s}</Italic>
                ))}
              </Display>
              <Text style={styles.note}>{t('We send you a 6-digit code. No password to remember.')}</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                onSubmitEditing={send}
                placeholder="you@example.com"
                placeholderTextColor={color.muted}
                accessibilityLabel={t('Email')}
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
              <Display size={36} fit>
                {rich(t('Check your *inbox*'), (s) => (
                  <Italic>{s}</Italic>
                ))}
              </Display>
              <Text style={styles.note}>
                {t('Enter the code we sent to {email}. It works for 10 minutes.', { email: sentTo })}
              </Text>
              <TextInput
                value={code}
                onChangeText={(typed) => {
                  const digits = typed.replace(/\D/g, '').slice(0, 6);
                  setCode(digits);
                  if (digits.length === 6) verify(digits);
                }}
                placeholder="000000"
                placeholderTextColor={color.borderStrong}
                accessibilityLabel={t('6-digit code')}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                autoFocus
                style={[styles.input, styles.code]}
              />
              <Pressable accessibilityRole="button" hitSlop={8} onPress={() => (setSentTo(null), setCode(''))}>
                <Line style={type.link}>{t('Use a different email or send a new code')}</Line>
              </Pressable>
            </>
          )}
          {error && (
            <Text accessibilityRole="alert" style={[type.body, { color: color.accent, fontSize: 14 }]}>
              {error}
            </Text>
          )}
        </ModalScroll>
        <ModalFooter onHeight={setFoot}>
          {!sentTo ? (
            <PrimaryButton
              label={busy ? t('Sending…') : t('Send code')}
              onPress={send}
              disabled={busy || !email.includes('@')}
              style={(busy || !email.includes('@')) && { opacity: 0.4 }}
            />
          ) : (
            <PrimaryButton
              label={busy ? t('Checking…') : t('Sign in')}
              onPress={() => verify(code)}
              disabled={busy || code.length !== 6}
              style={(busy || code.length !== 6) && { opacity: 0.4 }}
            />
          )}
        </ModalFooter>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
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
