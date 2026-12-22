import { Button, Gauge, HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  aspectRatio,
  buttonStyle,
  containerBackground,
  fixedSize,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  monospacedDigit,
  resizable,
  tint,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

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
  const ml = (props.glasses * 250).toLocaleString('en-US');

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
        <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(muted)]}>WATER</Text>
        <Spacer />
        <Image systemName="drop.fill" size={14} color={water} />
      </HStack>
      <Spacer />
      <Text modifiers={[font({ design: 'serif', size: 28 }), monospacedDigit(), foregroundStyle(ink)]}>
        {`${props.glasses} of ${props.goal}`}
      </Text>
      <Text
        modifiers={[font({ size: 11 }), foregroundStyle(muted)]}
      >{`${ml} / ${(props.goal * 250).toLocaleString('en-US')} ml`}</Text>
      <Spacer />
      <HStack spacing={6}>
        <Button
          target="water-add"
          modifiers={[buttonStyle('borderedProminent'), tint(ink)]}
          onPress={() => ({ ...props, glasses: props.glasses + 1, pending: props.pending + 1 })}
        >
          <Text modifiers={[font({ size: 14, weight: 'medium' }), foregroundStyle(bg), fixedSize()]}>+ 250 ml</Text>
        </Button>
        {props.pending > 0 ? (
          <Button
            target="water-undo"
            modifiers={[buttonStyle('plain'), accessibilityLabel('Undo the last glass')]}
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
