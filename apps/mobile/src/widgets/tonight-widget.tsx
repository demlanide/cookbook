import { HStack, Image, RoundedRectangle, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type TonightProps = {
  /** Tonight's planned dinner; empty title when nothing is planned. */
  title: string;
  /** Empty when nothing is planned. Props hold no nulls: the native side won't take them. */
  recipeId: string;
  /** 0 when unknown. */
  minutes: number;
  kcal: number;
  /** The recipe's placeholder color. */
  tone: string;
};

/** Tonight's dinner, opening into cook mode. Widget rules: no hooks, nothing from outside. */
const TonightWidget = (props: TonightProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const ink = dark ? '#F4F4F2' : '#111111';
  const muted = dark ? '#9A9A94' : '#666660';
  const accent = '#9C4126';
  const bg = dark ? '#111111' : '#FFFFFF';
  const planned = props.title.length > 0;
  const url = planned && props.recipeId ? `dinnershelf://recipe/${props.recipeId}/cook` : 'dinnershelf://meals';
  const facts = [props.minutes ? `${props.minutes} min` : null, props.kcal ? `${Math.round(props.kcal)} kcal` : null]
    .filter((x) => x !== null)
    .join(' · ');

  if (env.widgetFamily === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL(url)]}>
        <Text modifiers={[font({ size: 12, weight: 'semibold' })]}>Tonight</Text>
        <Text modifiers={[font({ size: 14 }), lineLimit(2)]}>{planned ? props.title : 'Nothing planned'}</Text>
      </VStack>
    );
  }

  return (
    <VStack alignment="leading" spacing={4} modifiers={[containerBackground(bg, 'widget'), widgetURL(url)]}>
      <HStack>
        <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(accent)]}>TONIGHT</Text>
        <Spacer />
        <ZStack modifiers={[frame({ width: 26, height: 30 })]}>
          <RoundedRectangle cornerRadius={13} modifiers={[foregroundStyle(props.tone || '#C98F6B')]} />
        </ZStack>
      </HStack>
      <Spacer />
      {planned ? (
        <>
          <Text modifiers={[font({ design: 'serif', size: 19 }), foregroundStyle(ink), lineLimit(3)]}>{props.title}</Text>
          {facts ? <Text modifiers={[font({ size: 11 }), foregroundStyle(muted)]}>{facts}</Text> : null}
        </>
      ) : (
        <>
          <Text modifiers={[font({ design: 'serif', size: 19 }), foregroundStyle(ink)]}>Nothing planned</Text>
          <HStack spacing={4}>
            <Image systemName="plus" size={10} color={muted} />
            <Text modifiers={[font({ size: 11 }), foregroundStyle(muted)]}>Plan a dinner</Text>
          </HStack>
        </>
      )}
    </VStack>
  );
};

export default createWidget('TonightWidget', TonightWidget, {
  title: '',
  recipeId: '',
  minutes: 0,
  kcal: 0,
  tone: '#C98F6B',
});
