import { HStack, Link, RoundedRectangle, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type RecentRecipe = { id: string; name: string; src: string; tone: string };

export type RecentProps = {
  /** Recipes in the Library. */
  total: number;
  recipes: RecentRecipe[];
};

/** The last three recipes saved, in the Library's arch shapes. Widget rules: no hooks, nothing from outside. */
const RecentWidget = (props: RecentProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const ink = dark ? '#F4F4F2' : '#111111';
  const muted = dark ? '#9A9A94' : '#666660';
  const bg = dark ? '#111111' : '#FFFFFF';
  return (
    <VStack alignment="leading" spacing={8} modifiers={[containerBackground(bg, 'widget'), widgetURL('dinnershelf://')]}>
      <HStack>
        <Text modifiers={[font({ design: 'serif', size: 17 }), foregroundStyle(ink)]}>Recently saved</Text>
        <Spacer />
        <Text modifiers={[font({ size: 11 }), foregroundStyle(muted)]}>{`${props.total} recipes`}</Text>
      </HStack>
      {props.recipes.length === 0 ? (
        <>
          <Spacer />
          <Text modifiers={[font({ size: 13 }), foregroundStyle(muted)]}>Share a recipe video or link to Dinner Shelf.</Text>
          <Spacer />
        </>
      ) : (
        <HStack alignment="top" spacing={10}>
          {props.recipes.map((r) => (
            <Link key={r.id} destination={`dinnershelf://recipe/${r.id}`}>
              <VStack alignment="leading" spacing={4}>
                <ZStack modifiers={[frame({ height: 54 })]}>
                  <RoundedRectangle cornerRadius={18} modifiers={[foregroundStyle(r.tone)]} />
                </ZStack>
                <Text modifiers={[font({ size: 12, weight: 'medium' }), foregroundStyle(ink), lineLimit(2)]}>{r.name}</Text>
                <Text modifiers={[font({ size: 10 }), foregroundStyle(muted), lineLimit(1)]}>{r.src}</Text>
              </VStack>
            </Link>
          ))}
        </HStack>
      )}
    </VStack>
  );
};

export default createWidget('RecentWidget', RecentWidget, { total: 0, recipes: [] });
