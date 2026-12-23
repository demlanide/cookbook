import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { Display, Italic, PrimaryButton, Sheet } from '@/components/ui';
import { gap, rich, t } from '@/i18n';
import { allowAsk, hasAiConsent, hasAskConsent, onAiConsentChange, setAiConsent } from '@/lib/ai-consent';
import { PRIVACY_URL } from '@/lib/config';
import { color, type } from '@/theme';
import { Line } from './line';

/**
 * Asks once before anything a person shares goes to the AI (App Store guideline 5.1.2(i)).
 *
 *   const ai = useAiConsent();
 *   if (!(await ai.ensure())) return;   // "Not now": nothing is sent
 *   …
 *   {ai.sheet}                           // rendered by the screen itself
 *
 * The sheet lives in the calling screen's own tree, so it opens over that screen even when the
 * screen is itself a modal (Import, the recipe editor, Quick add). `ensure()` settles only once
 * the sheet has fully gone (Sheet's afterClose), so whatever the caller opens next (the limit
 * sheet, the paywall) never meets a closing sheet. From inside another open sheet, don't call
 * `ensure()`: show <AiConsentContent> in that sheet's place instead, as Meals does for its
 * remove question; iOS can't open a second sheet over the first.
 */
export function useAiConsent(forChat = false) {
  const [asking, setAsking] = useState(false);
  const pending = useRef<{ resolve: (allowed: boolean) => void; allowed: boolean } | null>(null);

  const ensure = useCallback((): Promise<boolean> => {
    if (forChat ? hasAskConsent() : hasAiConsent()) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      pending.current?.resolve(false);
      pending.current = { resolve, allowed: false };
      setAsking(true);
    });
  }, [forChat]);

  const answer = (allowed: boolean) => {
    if (allowed) (forChat ? allowAsk : () => setAiConsent(true))();
    if (pending.current) pending.current.allowed = allowed;
    setAsking(false);
  };
  const settle = () => {
    const p = pending.current;
    pending.current = null;
    p?.resolve(p.allowed);
  };

  const sheet = (
    <Sheet
      visible={asking}
      onClose={() => answer(false)}
      afterClose={settle}
      label={forChat ? t('Asking the AI') : t('Reading recipes with AI')}
    >
      <AiConsentContent forChat={forChat} onAllow={() => answer(true)} onNotNow={() => answer(false)} />
    </Sheet>
  );
  return { ensure, sheet };
}

/** The question itself, for a sheet of its own or in place inside another sheet. */
export function AiConsentContent({
  forChat = false,
  onAllow,
  onNotNow,
}: {
  forChat?: boolean;
  onAllow: () => void;
  onNotNow: () => void;
}) {
  return (
    <View style={{ gap: 12, paddingTop: 6 }}>
      <Display size={28} fit>
        {rich(forChat ? t('Asking *the AI*') : t('Reading recipes *with AI*'), (s) => (
          <Italic>{s}</Italic>
        ))}
      </Display>
      <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
        {forChat
          ? t(
              'To answer you, Dinner Shelf sends what you type and the photos you add, with your diet, allergies and how many people you cook for, to Anthropic’s Claude AI. Your library, food log and name are not sent.',
            )
          : t(
              'To read a recipe from a link, screenshot or photo, and to estimate calories, Dinner Shelf sends what you share to Anthropic’s Claude AI.',
            )}
        {gap}
        {t('Anthropic uses it only to answer us and doesn’t train its models on it.')}
      </Text>
      <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
        {forChat
          ? t('Search, water and planning the week work without AI.')
          : t('Typing recipes and calories yourself never uses AI.')}
      </Text>
      <PrimaryButton
        label={forChat ? t('Allow and ask') : t('Allow AI reading')}
        onPress={onAllow}
        style={{ marginTop: 4 }}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 24 }}>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={onNotNow}>
          <Line style={type.link}>{t('Not now')}</Line>
        </Pressable>
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => Linking.openURL(PRIVACY_URL)}>
          <Line style={[type.link, { color: color.muted }]}>{t('Privacy Policy')}</Line>
        </Pressable>
      </View>
    </View>
  );
}

/** Whether AI reading is allowed right now, kept current (for the Profile switch). */
export function useAiConsentAllowed(): boolean {
  const [allowed, setAllowed] = useState(hasAiConsent);
  useEffect(() => onAiConsentChange(setAllowed), []);
  return allowed;
}
