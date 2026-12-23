import { HStack, Image, Link, RoundedRectangle, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  clipped,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  resizable,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

/** `image` is a small file:// copy the widget can read; empty shows the placeholder color. */
export type RecentRecipe = { id: string; name: string; image: string; tone: string };

export type RecentText = {
  recent: string;
  /** "12 recipes". */
  count: string;
  nothing: string;
};

export type RecentProps = {
  /** Recipes in the Library. */
  total: number;
  recipes: RecentRecipe[];
  /** Translated by the app; English until it has sent them. */
  text?: RecentText;
};

/** The last three recipes saved, with their photos. Widget rules: no hooks, nothing from outside. */
const RecentWidget = (props: RecentProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const ink = dark ? '#F4F4F2' : '#111111';
  const muted = dark ? '#9A9A94' : '#666660';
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
  const text: RecentText = {
    recent: 'Recently saved',
    count: props.total === 1 ? '1 recipe' : `${props.total} recipes`,
    nothing: 'Share a recipe video or link to Dinner Shelf.',
    ...props.text,
  };
  return (
    <VStack
      alignment="leading"
      spacing={8}
      modifiers={[containerBackground(bg, 'widget'), widgetURL('dinnershelf://')]}
    >
      <HStack spacing={8}>
        {logo}
        <Text
          modifiers={[font({ design: 'serif', size: 17 }), foregroundStyle(ink), lineLimit(1), minimumScaleFactor(0.6)]}
        >
          {text.recent}
        </Text>
        <Spacer />
        <Text modifiers={[font({ size: 11 }), foregroundStyle(muted), lineLimit(1), minimumScaleFactor(0.6)]}>
          {text.count}
        </Text>
      </HStack>
      {props.recipes.length === 0 ? (
        <>
          <Spacer />
          <Text modifiers={[font({ size: 13 }), foregroundStyle(muted), lineLimit(1), minimumScaleFactor(0.6)]}>
            {text.nothing}
          </Text>
          <Spacer />
        </>
      ) : (
        <HStack alignment="top" spacing={10}>
          {props.recipes.map((r) => (
            <Link key={r.id} destination={`dinnershelf://recipe/${r.id}`}>
              <VStack alignment="leading" spacing={4}>
                <ZStack modifiers={[frame({ height: 54 }), clipShape('roundedRectangle', 18)]}>
                  <RoundedRectangle cornerRadius={18} modifiers={[foregroundStyle(r.tone)]} />
                  {r.image ? (
                    <Image
                      uiImage={r.image}
                      modifiers={[
                        resizable(),
                        widgetAccentedRenderingMode('desaturated'),
                        aspectRatio({ contentMode: 'fill' }),
                        frame({ minWidth: 0, maxWidth: Infinity, minHeight: 0, maxHeight: 54 }),
                        clipped(),
                      ]}
                    />
                  ) : null}
                </ZStack>
                <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(ink), lineLimit(2)]}>
                  {r.name}
                </Text>
              </VStack>
            </Link>
          ))}
        </HStack>
      )}
    </VStack>
  );
};

export default createWidget('RecentWidget', RecentWidget, { total: 0, recipes: [] });
