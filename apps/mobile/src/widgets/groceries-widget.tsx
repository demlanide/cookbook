import { Button, HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  buttonStyle,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  resizable,
  strikethrough,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type GroceryRow = { id: string; name: string; qty: string; checked: boolean };

export type GroceriesText = {
  groceries: string;
  allDone: string;
  nothing: string;
  /** "3 to go" for every count ticking can lead to, by count: plurals can't be worked out in here. */
  toGo: Record<string, string>;
};

export type GroceriesProps = {
  items: GroceryRow[];
  /** Items not yet in the cart, the ones beyond this widget included. */
  left: number;
  /**
   * Items ticked or unticked on the widget since the app last looked. Ticks only change the
   * widget (it runs without the app); the app copies them to the list next time it opens.
   */
  changed: string[];
  /** Translated by the app; English until it has sent them. */
  text?: GroceriesText;
};

/** The shopping list, ticked off right on the home screen. Widget rules: no hooks, nothing from outside. */
const GroceriesWidget = (props: GroceriesProps, env: WidgetEnvironment) => {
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
  const text: GroceriesText = {
    groceries: 'Groceries',
    allDone: 'All in the cart',
    nothing: 'Plan a few meals and the list fills itself.',
    toGo: {},
    ...props.text,
  };
  const toGo = text.toGo[props.left] ?? `${props.left} to go`;
  const toggle = (id: string) => {
    const items = props.items.map((it) => (it.id === id ? { ...it, checked: !it.checked } : it));
    const changed = props.changed.includes(id) ? props.changed.filter((c) => c !== id) : [...props.changed, id];
    const nowChecked = items.find((it) => it.id === id)?.checked ?? false;
    return { ...props, items, changed, left: props.left + (nowChecked ? -1 : 1) };
  };
  return (
    <VStack
      alignment="leading"
      spacing={6}
      modifiers={[containerBackground(bg, 'widget'), widgetURL('dinnershelf://groceries')]}
    >
      <HStack spacing={8}>
        {logo}
        <Text
          modifiers={[font({ design: 'serif', size: 19 }), foregroundStyle(ink), lineLimit(1), minimumScaleFactor(0.6)]}
        >
          {text.groceries}
        </Text>
        <Spacer />
        <Text modifiers={[font({ size: 12 }), foregroundStyle(muted), lineLimit(1), minimumScaleFactor(0.6)]}>
          {props.left > 0 ? toGo : text.allDone}
        </Text>
      </HStack>
      {props.items.length === 0 ? (
        <>
          <Spacer />
          <Text modifiers={[font({ size: 13 }), foregroundStyle(muted), lineLimit(1), minimumScaleFactor(0.6)]}>
            {text.nothing}
          </Text>
        </>
      ) : (
        props.items.map((it) => (
          <Button key={it.id} target={`g-${it.id}`} modifiers={[buttonStyle('plain')]} onPress={() => toggle(it.id)}>
            <HStack spacing={10}>
              <Image
                systemName={it.checked ? 'checkmark.circle.fill' : 'circle'}
                size={18}
                color={it.checked ? muted : ink}
              />
              <Text
                modifiers={[
                  font({ size: 14 }),
                  foregroundStyle(it.checked ? muted : ink),
                  strikethrough({ isActive: it.checked, pattern: 'solid' }),
                  lineLimit(1),
                ]}
              >
                {it.name}
              </Text>
              <Spacer />
              {it.qty ? (
                <Text modifiers={[font({ size: 12 }), foregroundStyle(muted), lineLimit(1)]}>{it.qty}</Text>
              ) : null}
            </HStack>
          </Button>
        ))
      )}
      <Spacer />
    </VStack>
  );
};

export default createWidget('GroceriesWidget', GroceriesWidget, { items: [], left: 0, changed: [] });
