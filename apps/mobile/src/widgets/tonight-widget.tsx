import { HStack, Image, RoundedRectangle, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  clipped,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  layoutPriority,
  lineLimit,
  minimumScaleFactor,
  resizable,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type TonightText = {
  tonight: string;
  tonightCaps: string;
  nothing: string;
  planDinner: string;
  /** "35 min · 540 kcal"; empty when neither is known. */
  facts: string;
};

export type TonightProps = {
  /** Tonight's planned dinner; empty title when nothing is planned. */
  title: string;
  /** Empty when nothing is planned. Props hold no nulls: the native side won't take them. */
  recipeId: string;
  /** 0 when unknown. */
  minutes: number;
  kcal: number;
  /** The recipe's placeholder color, shown when there's no photo. */
  tone: string;
  /** Small file:// copy of the photo the widget can read; empty when there is none. */
  image: string;
  /** Translated by the app; English until it has sent them. */
  text?: TonightText;
};

/** Tonight's dinner, opening into cook mode. Widget rules: no hooks, nothing from outside. */
const TonightWidget = (props: TonightProps, env: WidgetEnvironment) => {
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
  const planned = props.title.length > 0;
  const url = planned && props.recipeId ? `dinnershelf://recipe/${props.recipeId}/cook` : 'dinnershelf://meals';
  const hours = Math.floor(props.minutes / 60);
  const rest = props.minutes % 60;
  const time =
    props.minutes >= 90 ? `${hours} hr${rest ? ` ${rest} min` : ''}` : props.minutes ? `${props.minutes} min` : '';
  const facts = [time || null, props.kcal ? `${Math.round(props.kcal)} kcal` : null]
    .filter((x) => x !== null)
    .join(' · ');
  // Props saved before the app was translated have no texts.
  const text: TonightText = {
    tonight: 'Tonight',
    tonightCaps: 'TONIGHT',
    nothing: 'Nothing planned',
    planDinner: 'Plan a dinner',
    facts,
    ...props.text,
  };

  if (env.widgetFamily === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL(url)]}>
        <HStack spacing={5}>
          <Image
            assetName="Logo"
            modifiers={[resizable(), aspectRatio({ contentMode: 'fit' }), frame({ width: 20, height: 12 })]}
          />
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), lineLimit(1), minimumScaleFactor(0.6)]}>
            {text.tonight}
          </Text>
        </HStack>
        <Text modifiers={[font({ size: 14 }), lineLimit(2)]}>{planned ? props.title : text.nothing}</Text>
      </VStack>
    );
  }

  return (
    <VStack alignment="leading" spacing={4} modifiers={[containerBackground(bg, 'widget'), widgetURL(url)]}>
      <HStack spacing={6}>
        {logo}
        <Text
          modifiers={[
            font({ size: 11, weight: 'semibold' }),
            foregroundStyle(accent),
            lineLimit(1),
            minimumScaleFactor(0.6),
          ]}
        >
          {text.tonightCaps}
        </Text>
        <Spacer />
      </HStack>
      {planned ? (
        <>
          <ZStack modifiers={[frame({ minHeight: 0, maxHeight: Infinity }), clipShape('roundedRectangle', 14)]}>
            <RoundedRectangle cornerRadius={14} modifiers={[foregroundStyle(props.tone || '#C98F6B')]} />
            {props.image ? (
              <Image
                uiImage={props.image}
                modifiers={[
                  resizable(),
                  widgetAccentedRenderingMode('desaturated'),
                  aspectRatio({ contentMode: 'fill' }),
                  frame({ minWidth: 0, maxWidth: Infinity, minHeight: 0, maxHeight: Infinity }),
                  clipped(),
                ]}
              />
            ) : null}
          </ZStack>
          <Text
            modifiers={[font({ design: 'serif', size: 15 }), foregroundStyle(ink), lineLimit(2), layoutPriority(1)]}
          >
            {props.title}
          </Text>
          {text.facts ? (
            <Text modifiers={[font({ size: 11 }), foregroundStyle(muted), lineLimit(1), minimumScaleFactor(0.6)]}>
              {text.facts}
            </Text>
          ) : null}
        </>
      ) : (
        <>
          <Spacer />
          <Text
            modifiers={[
              font({ design: 'serif', size: 19 }),
              foregroundStyle(ink),
              lineLimit(1),
              minimumScaleFactor(0.6),
            ]}
          >
            {text.nothing}
          </Text>
          <HStack spacing={4}>
            <Image systemName="plus" size={10} color={muted} />
            <Text modifiers={[font({ size: 11 }), foregroundStyle(muted), lineLimit(1), minimumScaleFactor(0.6)]}>
              {text.planDinner}
            </Text>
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
  image: '',
});
