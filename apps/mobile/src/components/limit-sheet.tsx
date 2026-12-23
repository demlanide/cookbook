import { router } from 'expo-router';
import { useRef } from 'react';
import { Text, View } from 'react-native';

import { Check } from '@/components/icons';
import { Display, Eyebrow, Italic, PrimaryButton, SecondaryButton, Sheet } from '@/components/ui';
import { useOffer } from '@/lib/billing';
import { shortDay } from '@/lib/plan';
import { color, font, type } from '@/theme';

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
      label="Free AI uses used up"
    >
      <View style={{ gap: 8, paddingTop: 6 }}>
        <Eyebrow>Free plan</Eyebrow>
        <Display size={30}>
          That’s all {limit} free AI uses <Italic>this month</Italic>
        </Display>
      </View>
      <View style={{ gap: 6 }}>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: color.mark }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={type.small}>
            {limit} of {limit} used
          </Text>
          <Text style={type.small}>Resets {day}</Text>
        </View>
      </View>
      {queuedUrl ? (
        <View style={{ padding: 12, borderRadius: 20, backgroundColor: color.surface, gap: 3 }}>
          <Text style={type.source}>Waiting in your queue</Text>
          <Text style={{ fontFamily: font.medium, fontSize: 14, color: color.ink }} numberOfLines={1}>
            {queuedUrl.replace(/^https?:\/\/(www\.)?/, '')}
          </Text>
          <Text style={type.small}>We keep the link, nothing is lost</Text>
        </View>
      ) : null}
      <View style={{ gap: 8 }}>
        {[
          'Imports, food from a photo or text, and calorie estimates use AI',
          'Typing recipes or calories in yourself never counts',
          'Your recipes, Meals, groceries and Discover stay free',
        ].map((t) => (
          <View key={t} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Check size={14} />
            <Text style={[type.body, { fontSize: 14 }]}>{t}</Text>
          </View>
        ))}
      </View>
      {offer !== null && (
        <PrimaryButton
          label={offer?.trialDays ? `Unlimited AI · try ${offer.trialDays} days free` : 'Unlimited AI with Premium'}
          onPress={() => {
            toPaywall.current = true;
            onClose();
          }}
        />
      )}
      <SecondaryButton label={queuedUrl ? `Import it on ${day}` : 'Not now'} onPress={onClose} />
    </Sheet>
  );
}
