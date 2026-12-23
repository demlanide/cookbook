import { Gauge, HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  resizable,
  tint,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type TodayMeal = {
  /** "BREAKFAST". */
  slot: string;
  /** What's planned or eaten there; empty when nothing. */
  name: string;
  /** 0 when there's nothing (props hold no nulls: the native side won't take them). */
  kcal: number;
  eaten: boolean;
};

export type TodayText = { kcalLeft: string; meals: string };

export type TodayProps = {
  day: string;
  /** "FRIDAY". */
  weekday: string;
  eaten: number;
  goal: number;
  tracking: boolean;
  meals: TodayMeal[];
  /** Language for the numbers. */
  locale?: string;
  /** Translated by the app; English until it has sent them. */
  text?: TodayText;
};

/** The day at a glance: calories left and the four meals, eaten and planned. Widget rules apply. */
const TodayWidget = (props: TodayProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const ink = dark ? '#F4F4F2' : '#111111';
  const muted = dark ? '#9A9A94' : '#666660';
  const accent = dark ? '#D9805F' : '#9C4126';
  const bg = dark ? '#111111' : '#FFFFFF';
  const logo = (
    <Image
      assetName="Logo"
      modifiers={[
        resizable(),
        aspectRatio({ contentMode: 'fit' }),
        frame({ width: 26, height: 16 }),
        foregroundStyle(ink),
      ]}
    />
  );
  const fmt = (n: number) => Math.round(n).toLocaleString(props.locale ?? 'en-US');
  // Props saved before the app was translated have no texts.
  const text: TodayText = { kcalLeft: 'kcal left', meals: 'Meals', ...props.text };
  const left = Math.max(0, props.goal - props.eaten);
  const ratio = props.goal > 0 ? Math.min(1, props.eaten / props.goal) : 0;
  return (
    <HStack spacing={14} modifiers={[containerBackground(bg, 'widget'), widgetURL('dinnershelf://meals')]}>
      <VStack alignment="leading" spacing={4} modifiers={[frame({ width: 104, alignment: 'leading' })]}>
        <HStack spacing={5}>
          {logo}
          <Text
            modifiers={[
              font({ size: 10, weight: 'semibold' }),
              foregroundStyle(muted),
              lineLimit(1),
              minimumScaleFactor(0.6),
            ]}
          >
            {props.weekday.toUpperCase()}
          </Text>
        </HStack>
        <Spacer />
        {props.tracking ? (
          <>
            <Gauge
              value={ratio}
              modifiers={[
                gaugeStyle('circularCapacity'),
                tint(props.eaten > props.goal ? accent : ink),
                frame({ width: 48, height: 48 }),
              ]}
            >
              <Text> </Text>
            </Gauge>
            <Text
              modifiers={[
                font({ design: 'serif', size: 22 }),
                monospacedDigit(),
                foregroundStyle(ink),
                lineLimit(1),
                minimumScaleFactor(0.6),
              ]}
            >
              {fmt(left)}
            </Text>
            <Text modifiers={[font({ size: 11 }), foregroundStyle(muted), lineLimit(1), minimumScaleFactor(0.6)]}>
              {text.kcalLeft}
            </Text>
          </>
        ) : (
          <Text
            modifiers={[
              font({ design: 'serif', size: 20 }),
              foregroundStyle(ink),
              lineLimit(1),
              minimumScaleFactor(0.6),
            ]}
          >
            {text.meals}
          </Text>
        )}
      </VStack>
      <VStack alignment="leading" spacing={6}>
        {props.meals.map((m, i) => (
          <HStack key={i} spacing={6}>
            <Image systemName={m.eaten ? 'checkmark.circle.fill' : 'circle'} size={12} color={m.eaten ? ink : muted} />
            <VStack alignment="leading" spacing={0}>
              <Text
                modifiers={[
                  font({ size: 10, weight: 'semibold' }),
                  foregroundStyle(muted),
                  lineLimit(1),
                  minimumScaleFactor(0.6),
                ]}
              >
                {m.slot.toUpperCase()}
              </Text>
              <Text modifiers={[font({ size: 13 }), foregroundStyle(m.name ? ink : muted), lineLimit(1)]}>
                {m.name || '—'}
              </Text>
            </VStack>
            <Spacer />
            {m.kcal > 0 ? (
              <Text
                modifiers={[
                  font({ size: 11 }),
                  monospacedDigit(),
                  foregroundStyle(muted),
                  lineLimit(1),
                  minimumScaleFactor(0.6),
                ]}
              >
                {fmt(m.kcal)}
              </Text>
            ) : null}
          </HStack>
        ))}
      </VStack>
    </HStack>
  );
};

export default createWidget('TodayWidget', TodayWidget, {
  day: '',
  weekday: 'Today',
  eaten: 0,
  goal: 2000,
  tracking: false,
  meals: [],
});
