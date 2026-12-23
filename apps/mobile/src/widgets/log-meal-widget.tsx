import { HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  padding,
  resizable,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type LogMealText = { logMeal: string; snap: string; describe: string; paste: string };

export type LogMealProps = {
  /** Translated by the app; English until it has sent them. */
  text?: LogMealText;
};

/**
 * Three ways in: snap a photo (opens straight on the camera), paste a link, or describe what you
 * ate. Widget rules: no hooks, nothing from outside.
 */
const LogMealWidget = (props: LogMealProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const ink = dark ? '#F4F4F2' : '#111111';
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
  // Props saved before the app was translated have no texts.
  const text: LogMealText = {
    logMeal: 'Log a meal',
    snap: 'Snap a photo',
    describe: 'Describe it',
    paste: 'Paste a link',
    ...props.text,
  };
  const row = (icon: 'camera.fill' | 'link' | 'pencil', label: string, url: string) => (
    <Link destination={url}>
      <HStack spacing={6} modifiers={[padding({ vertical: 3 }), frame({ maxWidth: Infinity, alignment: 'leading' })]}>
        <Image systemName={icon} size={13} color={ink} modifiers={[frame({ width: 20 })]} />
        <Text
          modifiers={[
            font({ size: 14, weight: 'medium' }),
            foregroundStyle(ink),
            lineLimit(1),
            minimumScaleFactor(0.6),
          ]}
        >
          {label}
        </Text>
      </HStack>
    </Link>
  );
  return (
    <VStack
      alignment="leading"
      spacing={4}
      modifiers={[containerBackground(bg, 'widget'), widgetURL('dinnershelf://meals/quick')]}
    >
      {logo}
      <Text
        modifiers={[font({ design: 'serif', size: 20 }), foregroundStyle(ink), lineLimit(1), minimumScaleFactor(0.6)]}
      >
        {text.logMeal}
      </Text>
      <Spacer />
      {row('camera.fill', text.snap, 'dinnershelf://meals?snap=1')}
      {row('pencil', text.describe, 'dinnershelf://meals/quick')}
      {row('link', text.paste, 'dinnershelf://import')}
    </VStack>
  );
};

export default createWidget('LogMealWidget', LogMealWidget, {});
