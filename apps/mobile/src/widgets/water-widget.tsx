import { Button, Gauge, HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  aspectRatio,
  buttonStyle,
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

/** {n} and {total} are filled in here, since a tap on the widget changes them. */
export type WaterText = {
  water: string;
  /** "{n} of {total}". */
  glasses: string;
  /** "{n} / {total} ml". */
  ml: string;
  add: string;
  undo: string;
};

export type WaterProps = {
  /** "YYYY-MM-DD" the glasses are for. */
  day: string;
  glasses: number;
  goal: number;
  /**
   * Glasses added with + since the app last looked. The tap only changes the widget (it runs
   * without the app); the app moves them into the day's log next time it opens. While there are
   * any, the widget offers to take the last one back.
   */
  pending: number;
  /** Language for the numbers. */
  locale?: string;
  /** Translated by the app; English until it has sent them. */
  text?: WaterText;
};

/** Glasses of water today, + 250 ml right on the home screen. Widget rules: no hooks, nothing from outside. */
const WaterWidget = (props: WaterProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const ink = dark ? '#F4F4F2' : '#111111';
  const muted = dark ? '#9A9A94' : '#666660';
  const water = '#4F7FA6';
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
  const ratio = props.goal > 0 ? Math.min(1, props.glasses / props.goal) : 0;
  // Props saved before the app was translated have no texts.
  const text: WaterText = {
    water: 'WATER',
    glasses: '{n} of {total}',
    ml: '{n} / {total} ml',
    add: '+ 250 ml',
    undo: 'Undo the last glass',
    ...props.text,
  };
  const fmt = (n: number) => n.toLocaleString(props.locale ?? 'en-US');
  const fill = (s: string, n: string, total: string) => s.replace('{n}', n).replace('{total}', total);

  if (env.widgetFamily === 'accessoryCircular') {
    return (
      <Gauge
        value={ratio}
        modifiers={[gaugeStyle('circularCapacity'), widgetURL('dinnershelf://meals')]}
        currentValueLabel={
          <Text modifiers={[font({ size: 13, weight: 'semibold' }), monospacedDigit()]}>{String(props.glasses)}</Text>
        }
      >
        <Image systemName="drop.fill" />
      </Gauge>
    );
  }

  return (
    <VStack
      alignment="leading"
      spacing={4}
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
          {text.water}
        </Text>
        <Spacer />
        <Image systemName="drop.fill" size={14} color={water} />
      </HStack>
      <Spacer />
      <Text
        modifiers={[
          font({ design: 'serif', size: 28 }),
          monospacedDigit(),
          foregroundStyle(ink),
          lineLimit(1),
          minimumScaleFactor(0.6),
        ]}
      >
        {fill(text.glasses, String(props.glasses), String(props.goal))}
      </Text>
      <Text modifiers={[font({ size: 11 }), foregroundStyle(muted), lineLimit(1), minimumScaleFactor(0.6)]}>
        {fill(text.ml, fmt(props.glasses * 250), fmt(props.goal * 250))}
      </Text>
      <Spacer />
      <HStack spacing={6}>
        <Button
          target="water-add"
          modifiers={[buttonStyle('borderedProminent'), tint(ink)]}
          onPress={() => ({ ...props, glasses: props.glasses + 1, pending: props.pending + 1 })}
        >
          <Text
            modifiers={[
              font({ size: 14, weight: 'medium' }),
              foregroundStyle(bg),
              lineLimit(1),
              minimumScaleFactor(0.6),
            ]}
          >
            {text.add}
          </Text>
        </Button>
        {props.pending > 0 ? (
          <Button
            target="water-undo"
            modifiers={[buttonStyle('plain'), accessibilityLabel(text.undo)]}
            onPress={() =>
              props.pending > 0
                ? { ...props, glasses: Math.max(0, props.glasses - 1), pending: props.pending - 1 }
                : { ...props }
            }
          >
            <Image systemName="arrow.uturn.backward.circle.fill" size={28} color={muted} />
          </Button>
        ) : null}
      </HStack>
    </VStack>
  );
};

export default createWidget('WaterWidget', WaterWidget, { day: '', glasses: 0, goal: 8, pending: 0 });
