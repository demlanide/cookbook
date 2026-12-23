import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SOURCE_LABEL, type CreatorRequestAction } from '@dinnershelf/shared';

import { DiscoverArt } from '@/components/discover-cards';
import { Check } from '@/components/icons';
import { ModalBar, ModalFooter, ModalScroll } from '@/components/modal';
import { Display, Eyebrow, Italic, PrimaryButton } from '@/components/ui';
import { rich, t } from '@/i18n';
import { CREATORS_EMAIL } from '@/lib/config';
import { fetchRecipe, sendCreatorRequest, useRemote } from '@/lib/discover';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

const OPTIONS: [CreatorRequestAction, string, string][] = [
  [
    'remove',
    t('Remove it from Discover'),
    t('We hide it within 24 hours of confirming. People who saved it for themselves keep their copy.'),
  ],
  ['fix', t('Keep it, fix the credit'), t('Wrong handle, or you want people sent to your site or shop.')],
  ['claim', t('Keep it, it’s mine'), t('Get a creator badge on all your recipes in Discover.')],
];

/** "Is this your recipe?": creators can have a recipe removed, the credit fixed, or claim their recipes. */
export default function CreatorClaimScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [foot, setFoot] = useState(130);
  const recipe = useRemote(() => fetchRecipe(id), [id]);
  const [action, setAction] = useState<CreatorRequestAction>('remove');
  const [creditTo, setCreditTo] = useState('');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = recipe.data;
  const name = r?.creator;
  const platform = r ? t(SOURCE_LABEL[r.platform]) : '';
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
      t('Request sent'),
      name
        ? t(
            'We’ll send a code by DM to {name}. Once you confirm it, the recipe is gone from Discover within 24 hours. We reply to your email either way.',
            { name },
          )
        : t(
            'We’ll send a code by DM to the account that posted it. Once you confirm it, the recipe is gone from Discover within 24 hours. We reply to your email either way.',
          ),
    ],
    fix: [
      t('Thanks, we’ll fix it'),
      name
        ? t('Once you confirm the code we DM to {name}, the new credit shows on this recipe.', { name })
        : t('Once you confirm the code we DM to the account that posted it, the new credit shows on this recipe.'),
    ],
    claim: [
      t('Almost there'),
      name
        ? t('Confirm the code we DM to {name} and your creator badge appears on all your recipes in Discover.', {
            name,
          })
        : t(
            'Confirm the code we DM to the account that posted it and your creator badge appears on all your recipes in Discover.',
          ),
    ],
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ModalBar title={t('For creators')} />
      <View style={{ flex: 1 }}>
        <ModalScroll under={foot} contentContainerStyle={{ gap: 16 }}>
          <Display size={36} fit>
            {rich(t('Is this *your recipe?*'), (s) => (
              <Italic>{s}</Italic>
            ))}
          </Display>
          {r && (
            <View style={styles.recipe}>
              <DiscoverArt card={r} style={styles.thumb} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.title} numberOfLines={1}>
                  {r.title}
                </Text>
                <Line style={type.small}>
                  {name ? t('Credited to {name}', { name }) : t('Credited to the account that posted it')} ·{' '}
                  {['tiktok', 'instagram', 'youtube'].includes(r.platform)
                    ? t('{platform} post', { platform })
                    : t('{platform} page', { platform })}
                </Line>
              </View>
            </View>
          )}

          {!sent ? (
            <>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel={t('What would you like to do')}
                style={{ gap: 8 }}
              >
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
                        <Line style={type.bodyMedium}>{label}</Line>
                        <Text style={[type.small, { lineHeight: 17 }]}>{note}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
              {action === 'fix' && (
                <View style={{ gap: 6 }}>
                  <Eyebrow>{t('Credit it to')}</Eyebrow>
                  <TextInput
                    value={creditTo}
                    onChangeText={setCreditTo}
                    placeholder={t('@handle or link to your site')}
                    placeholderTextColor={color.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    accessibilityLabel={t('Credit it to')}
                    style={styles.input}
                  />
                </View>
              )}
              <View style={{ gap: 6 }}>
                <Eyebrow>{t('Your email')}</Eyebrow>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder={t('So we can reply')}
                  placeholderTextColor={color.muted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  accessibilityLabel={t('Your email')}
                  style={styles.input}
                />
                <Text style={[type.small, { lineHeight: 17 }]}>
                  {name
                    ? t('To confirm it’s you, we send a code by DM to {name} on {platform}.', { name, platform })
                    : t('To confirm it’s you, we send a code by DM to the account that posted it.')}
                </Text>
              </View>
              {error && (
                <Text accessibilityRole="alert" style={[type.body, { color: color.accent, fontSize: 14 }]}>
                  {t(error)}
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
        </ModalScroll>
        <ModalFooter onHeight={setFoot}>
          {!sent ? (
            <PrimaryButton
              label={
                busy
                  ? t('Sending…')
                  : action === 'remove'
                    ? t('Ask to remove')
                    : action === 'fix'
                      ? t('Send correction')
                      : t('Claim my recipes')
              }
              onPress={send}
              disabled={!ready || busy}
              style={(!ready || busy) && { opacity: 0.4 }}
            />
          ) : (
            <PrimaryButton label={t('Back to Discover')} onPress={() => router.back()} />
          )}
          <Text style={[type.small, { textAlign: 'center' }]}>
            {rich(t('Not the creator but something’s wrong? Write to *{email}*', { email: CREATORS_EMAIL }), (s) => (
              <Text
                style={{ textDecorationLine: 'underline' }}
                onPress={() => Linking.openURL(`mailto:${CREATORS_EMAIL}`)}
              >
                {s}
              </Text>
            ))}
          </Text>
        </ModalFooter>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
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
