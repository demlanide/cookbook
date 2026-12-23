import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { Check } from '@/components/icons';
import { Display, Italic, PrimaryButton, Sheet } from '@/components/ui';
import { saveSettings, type Settings } from '@/db/settings';
import { rich, t } from '@/i18n';
import { PRIVACY_URL } from '@/lib/config';
import { color, font, type } from '@/theme';
import { Line } from './line';

/**
 * Asks before calorie or water tracking keeps health-related data (a goal, food and water logs).
 * The wording is the legal docs' ("App & website texts" §2): the box is never ticked for them, and
 * without it recipes, collections, groceries and cook mode all work; only tracking stays off.
 *
 *   const health = useHealthConsent(settings);
 *   if (!(await health.ensure())) return;   // "Not now": tracking stays off
 *   …
 *   {health.sheet}
 */
export function useHealthConsent(settings: Settings | null | undefined) {
  const db = useSQLiteContext();
  const [asking, setAsking] = useState(false);
  const pending = useRef<{ resolve: (ok: boolean) => void; ok: boolean } | null>(null);
  const given = !!settings?.healthConsentAt;

  const ensure = useCallback((): Promise<boolean> => {
    if (given) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      pending.current?.resolve(false);
      pending.current = { resolve, ok: false };
      setAsking(true);
    });
  }, [given]);

  const answer = async (ok: boolean) => {
    if (ok) await saveSettings(db, { healthConsentAt: new Date().toISOString() });
    if (pending.current) pending.current.ok = ok;
    setAsking(false);
  };
  const settle = () => {
    const p = pending.current;
    pending.current = null;
    p?.resolve(p.ok);
  };

  const sheet = (
    <Sheet
      visible={asking}
      onClose={() => void answer(false)}
      afterClose={settle}
      label={t('Track calories and water?')}
    >
      <HealthConsentContent onAgree={() => void answer(true)} onNotNow={() => void answer(false)} />
    </Sheet>
  );
  return { ensure, sheet, given };
}

export function HealthConsentContent({ onAgree, onNotNow }: { onAgree: () => void; onNotNow: () => void }) {
  const [ticked, setTicked] = useState(false);
  return (
    <View style={{ gap: 12, paddingTop: 6 }}>
      <Display size={28} fit>
        {rich(t('Track calories *and water?*'), (s) => (
          <Italic>{s}</Italic>
        ))}
      </Display>
      <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
        {t(
          'To show your daily ring and count calories from photos, Dinner Shelf stores your goal, food and water logs, diet and allergies. This can say something about your health. We use it only to run these features. We never sell it or use it for ads.',
        )}
      </Text>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: ticked }}
        onPress={() => setTicked(!ticked)}
        style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 4 }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 7,
            borderWidth: 1.5,
            borderColor: ticked ? color.mark : color.border,
            backgroundColor: ticked ? color.mark : color.bg,
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 1,
          }}
        >
          {ticked ? <Check size={14} color={color.onInk} /> : null}
        </View>
        <Text style={[type.body, { flex: 1, fontSize: 14, lineHeight: 20, color: color.ink }]}>
          {t(
            'I agree that Dinner Shelf processes my food, water and goal data to provide calorie and water tracking. I can withdraw this any time in Profile → Health data.',
          )}
        </Text>
      </Pressable>
      <PrimaryButton
        label={t('Agree and continue')}
        disabled={!ticked}
        onPress={onAgree}
        style={{ marginTop: 4, opacity: ticked ? 1 : 0.4 }}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 24 }}>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={onNotNow}>
          <Line style={type.link}>{t('Not now')}</Line>
        </Pressable>
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => Linking.openURL(`${PRIVACY_URL}#health`)}>
          <Line style={[type.link, { color: color.muted, fontFamily: font.body }]}>
            {t('How we use health-related data')}
          </Line>
        </Pressable>
      </View>
    </View>
  );
}
