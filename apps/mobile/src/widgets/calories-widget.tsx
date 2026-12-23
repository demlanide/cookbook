import { Gauge, HStack, Image, Link, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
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
  padding,
  resizable,
  tint,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type CaloriesText = {
  today: string;
  /** "1,240 kcal left", for the one-line widget. */
  inline: string;
  kcal: string;
  kcalLeft: string;
  logMeal: string;
  /** "760 of 2,000 eaten". */
  eaten: string;
  tapPlus: string;
};

export type CaloriesProps = {
  /** "YYYY-MM-DD" these numbers are for. */
  day: string;
  eaten: number;
  goal: number;
  /** Calorie tracking is on (Profile › Daily goals). */
  tracking: boolean;
  /** Language for the numbers. */
  locale?: string;
  /** Translated by the app; English until it has sent them. */
  text?: CaloriesText;
};

/**
 * Calories left for the day: a ring on the home screen with + to log something, a gauge or one
 * line on the Lock Screen. Widget rules: no hooks, nothing from outside this function.
 */
const CaloriesWidget = (props: CaloriesProps, env: WidgetEnvironment) => {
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
  const left = Math.max(0, props.goal - props.eaten);
  const over = props.eaten > props.goal;
  const fmt = (n: number) => Math.round(n).toLocaleString(props.locale ?? 'en-US');
  // Props saved before the app was translated have no texts.
  const text: CaloriesText = {
    today: 'TODAY',
    inline: `${fmt(left)} kcal left`,
    kcal: 'kcal',
    kcalLeft: 'kcal left',
    logMeal: 'Log a meal',
    eaten: `${fmt(props.eaten)} of ${fmt(props.goal)} eaten`,
    tapPlus: 'Tap + to add what you ate',
    ...props.text,
  };
  const ratio = props.goal > 0 ? Math.min(1, props.eaten / props.goal) : 0;

  if (env.widgetFamily === 'accessoryInline') {
    return <Text modifiers={[widgetURL('dinnershelf://meals')]}>{props.tracking ? text.inline : 'Dinner Shelf'}</Text>;
  }
  if (env.widgetFamily === 'accessoryCircular') {
    return (
      <Gauge
        value={ratio}
        modifiers={[gaugeStyle('circularCapacity'), widgetURL('dinnershelf://meals')]}
        currentValueLabel={
          <Text
            modifiers={[
              font({ size: 12, weight: 'semibold' }),
              monospacedDigit(),
              lineLimit(1),
              minimumScaleFactor(0.6),
            ]}
          >
            {fmt(left)}
          </Text>
        }
      >
        <Text>{text.kcal}</Text>
      </Gauge>
    );
  }

  return (
    <VStack
      alignment="leading"
      spacing={6}
      modifiers={[containerBackground(bg, 'widget'), widgetURL('dinnershelf://meals')]}
    >
      <HStack spacing={6}>
        {logo}
        <Text
          modifiers={[
            font({ size: 11, weight: 'semibold' }),
            foregroundStyle(muted),
            lineLimit(1),
            minimumScaleFactor(0.6),
          ]}
        >
          {text.today}
        </Text>
        <Spacer />
        <Link destination="dinnershelf://meals/quick">
          <ZStack modifiers={[frame({ width: 26, height: 26 })]}>
            <Image systemName="plus.circle.fill" size={24} color={ink} />
          </ZStack>
        </Link>
      </HStack>
      <Spacer />
      {props.tracking ? (
        <HStack spacing={10}>
          <Gauge
            value={ratio}
            modifiers={[gaugeStyle('circularCapacity'), tint(over ? accent : ink), frame({ width: 52, height: 52 })]}
          >
            <Text> </Text>
          </Gauge>
          <VStack alignment="leading" spacing={0}>
            <Text
              modifiers={[
                font({ design: 'serif', size: 26 }),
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
          </VStack>
        </HStack>
      ) : (
        <Text
          modifiers={[font({ design: 'serif', size: 20 }), foregroundStyle(ink), lineLimit(1), minimumScaleFactor(0.6)]}
        >
          {text.logMeal}
        </Text>
      )}
      <Text
        modifiers={[
          font({ size: 11 }),
          foregroundStyle(muted),
          lineLimit(1),
          padding({ top: 2 }),
          minimumScaleFactor(0.6),
        ]}
      >
        {props.tracking ? text.eaten : text.tapPlus}
      </Text>
    </VStack>
  );
};

export default createWidget('CaloriesWidget', CaloriesWidget, { day: '', eaten: 0, goal: 2000, tracking: false });
