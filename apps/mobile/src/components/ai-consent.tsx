import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { Display, Italic, PrimaryButton, Sheet } from '@/components/ui';
import { hasAiConsent, onAiConsentChange, setAiConsent } from '@/lib/ai-consent';
import { PRIVACY_URL } from '@/lib/config';
import { color, type } from '@/theme';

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
export function useAiConsent() {
  const [asking, setAsking] = useState(false);
  const pending = useRef<{ resolve: (allowed: boolean) => void; allowed: boolean } | null>(null);

  const ensure = useCallback((): Promise<boolean> => {
    if (hasAiConsent()) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      pending.current?.resolve(false);
      pending.current = { resolve, allowed: false };
      setAsking(true);
    });
  }, []);

  const answer = (allowed: boolean) => {
    if (allowed) setAiConsent(true);
    if (pending.current) pending.current.allowed = allowed;
    setAsking(false);
  };
  const settle = () => {
    const p = pending.current;
    pending.current = null;
    p?.resolve(p.allowed);
  };

  const sheet = (
    <Sheet visible={asking} onClose={() => answer(false)} afterClose={settle} label="Reading recipes with AI">
      <AiConsentContent onAllow={() => answer(true)} onNotNow={() => answer(false)} />
    </Sheet>
  );
  return { ensure, sheet };
}

/** The question itself, for a sheet of its own or in place inside another sheet. */
export function AiConsentContent({ onAllow, onNotNow }: { onAllow: () => void; onNotNow: () => void }) {
  return (
    <View style={{ gap: 12, paddingTop: 6 }}>
      <Display size={28}>
        Reading recipes <Italic>with AI</Italic>
      </Display>
      <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
        To read a recipe from a link, screenshot or photo, and to estimate calories, Dinner Shelf sends what you share
        to Anthropic’s Claude AI. Anthropic uses it only to answer us and doesn’t train its models on it.
      </Text>
      <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
        Typing recipes and calories yourself never uses AI.
      </Text>
      <PrimaryButton label="Allow AI reading" onPress={onAllow} style={{ marginTop: 4 }} />
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 24 }}>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={onNotNow}>
          <Text style={type.link}>Not now</Text>
        </Pressable>
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => Linking.openURL(PRIVACY_URL)}>
          <Text style={[type.link, { color: color.muted }]}>Privacy Policy</Text>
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
