import { router } from 'expo-router';
import { useRef } from 'react';
import { Text, View } from 'react-native';

import { Check } from '@/components/icons';
import { Display, Eyebrow, Italic, PrimaryButton, SecondaryButton, Sheet } from '@/components/ui';
import { rich, t, tn } from '@/i18n';
import { useOffer } from '@/lib/billing';
import { shortDay } from '@/lib/plan';
import { color, font, type } from '@/theme';
import { Line } from './line';

/**
 * "That's all 10 free AI uses this month". Imports, food logged from a photo or text and calorie
 * estimates share them; a link that couldn't be imported waits in the queue, nothing is lost.
 */
export function LimitSheet({
  visible,
  onClose,
  limit,
  resetsAt,
  queuedUrl,
}: {
  visible: boolean;
  onClose: () => void;
  limit: number;
  resetsAt: string;
  queuedUrl?: string | null;
}) {
  const day = shortDay(resetsAt);
  const toPaywall = useRef(false);
  const offer = useOffer();
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      afterClose={() => {
        // The paywall opens once this sheet is gone; iOS can't present it over a closing sheet.
        if (!toPaywall.current) return;
        toPaywall.current = false;
        router.push('/paywall');
      }}
      label={t('Free AI uses used up')}
    >
      <View style={{ gap: 8, paddingTop: 6 }}>
        <Eyebrow>{t('Free plan')}</Eyebrow>
        <Display size={30}>
          {rich(
            tn(limit, 'That’s all {n} free AI use *this month*', 'That’s all {n} free AI uses *this month*'),
            (s) => (
              <Italic>{s}</Italic>
            ),
          )}
        </Display>
      </View>
      <View style={{ gap: 6 }}>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: color.mark }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Line style={type.small}>{t('{n} of {total} used', { n: limit, total: limit })}</Line>
          <Line style={type.small}>{t('Resets {day}', { day })}</Line>
        </View>
      </View>
      {queuedUrl ? (
        <View style={{ padding: 12, borderRadius: 20, backgroundColor: color.surface, gap: 3 }}>
          <Line style={type.source}>{t('Waiting in your queue')}</Line>
          <Text style={{ fontFamily: font.medium, fontSize: 14, color: color.ink }} numberOfLines={1}>
            {queuedUrl.replace(/^https?:\/\/(www\.)?/, '')}
          </Text>
          <Line style={type.small}>{t('We keep the link, nothing is lost')}</Line>
        </View>
      ) : null}
      <View style={{ gap: 8 }}>
        {[
          t('Imports, food from a photo or text, and calorie estimates use AI'),
          t('Typing recipes or calories in yourself never counts'),
          t('Your recipes, Meals, groceries and Discover stay free'),
        ].map((line) => (
          <View key={line} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Check size={14} />
            <Text style={[type.body, { fontSize: 14 }]}>{line}</Text>
          </View>
        ))}
      </View>
      {offer !== null && (
        <PrimaryButton
          label={
            offer?.trialDays
              ? tn(offer.trialDays, 'Unlimited AI · try {n} day free', 'Unlimited AI · try {n} days free')
              : t('Unlimited AI with Premium')
          }
          onPress={() => {
            toPaywall.current = true;
            onClose();
          }}
        />
      )}
      <SecondaryButton label={queuedUrl ? t('Import it on {day}', { day }) : t('Not now')} onPress={onClose} />
    </Sheet>
  );
}
