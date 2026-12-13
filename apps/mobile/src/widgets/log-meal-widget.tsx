import { HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, padding, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type LogMealProps = Record<string, never>;

/**
 * Three ways in: snap a photo (opens straight on the camera), paste a link, or describe what you
 * ate. Widget rules: no hooks, nothing from outside.
 */
const LogMealWidget = (_props: LogMealProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const ink = dark ? '#F4F4F2' : '#111111';
  const muted = dark ? '#9A9A94' : '#666660';
  const bg = dark ? '#111111' : '#FFFFFF';
  const row = (icon: 'camera.fill' | 'link' | 'pencil', label: string, url: string) => (
    <Link destination={url}>
      <HStack spacing={8} modifiers={[padding({ vertical: 3 })]}>
        <Image systemName={icon} size={13} color={ink} />
        <Text modifiers={[font({ size: 14, weight: 'medium' }), foregroundStyle(ink)]}>{label}</Text>
        <Spacer />
      </HStack>
    </Link>
  );
  return (
    <VStack
      alignment="leading"
      spacing={4}
      modifiers={[containerBackground(bg, 'widget'), widgetURL('dinnershelf://meals/quick')]}
    >
      <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(muted)]}>DINNER SHELF</Text>
      <Text modifiers={[font({ design: 'serif', size: 20 }), foregroundStyle(ink)]}>Log a meal</Text>
      <Spacer />
      {row('camera.fill', 'Snap a photo', 'dinnershelf://meals/quick?photo=1')}
      {row('pencil', 'Describe it', 'dinnershelf://meals/quick')}
      {row('link', 'Paste a link', 'dinnershelf://import')}
    </VStack>
  );
};

export default createWidget('LogMealWidget', LogMealWidget, {});
