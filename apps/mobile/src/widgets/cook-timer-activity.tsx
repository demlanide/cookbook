import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  multilineTextAlignment,
  padding,
  resizable,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity } from 'expo-widgets';

export type CookTimerProps = {
  /** Recipe title. */
  title: string;
  /** "Rice", "Oven". */
  label: string;
  /** 1-based step number. */
  step: number;
  /** Epoch ms the timer started counting from and will ring at. */
  startedAt: number;
  endsAt: number;
  /** "8:12" when paused, otherwise empty. */
  pausedAt: string;
  /** Other timers running for this recipe. */
  others: number;
  /** The same in the app's language; missing in an activity started before the app spoke it. */
  text?: { stepCaps: string; step: string; caption: string };
};

/**
 * Lock Screen and Dynamic Island for a running cook-mode timer. iOS counts the time down
 * itself, so it stays right with the app closed. Widget rules: no hooks, no outside values.
 */
const CookTimerActivity = (props: CookTimerProps) => {
  'widget';
  const accent = '#9C4126';
  const range = { lower: new Date(props.startedAt), upper: new Date(props.endsAt) };
  // A counting-down Text asks for all the width it can get; fixed widths keep the island tight.
  const countdown = (size: number, width: number) =>
    props.pausedAt ? (
      <Text
        modifiers={[
          font({ size }),
          monospacedDigit(),
          multilineTextAlignment('trailing'),
          frame({ width, alignment: 'trailing' }),
        ]}
      >
        {props.pausedAt}
      </Text>
    ) : (
      <Text
        timerInterval={range}
        countsDown
        modifiers={[
          font({ size }),
          monospacedDigit(),
          multilineTextAlignment('trailing'),
          frame({ width, alignment: 'trailing' }),
        ]}
      />
    );
  const caption = props.text
    ? props.text.caption
    : props.pausedAt
      ? `Paused · ${props.label}`
      : props.others > 0
        ? `${props.label} · ${props.others} more running`
        : props.label;
  return {
    banner: (
      <HStack modifiers={[padding({ all: 16 })]}>
        <VStack alignment="leading">
          <HStack spacing={6}>
            <Image
              assetName="Logo"
              modifiers={[resizable(), aspectRatio({ contentMode: 'fit' }), frame({ width: 26, height: 16 })]}
            />
            <Text
              modifiers={[
                font({ weight: 'semibold', size: 11 }),
                foregroundStyle(accent),
                lineLimit(1),
                minimumScaleFactor(0.6),
              ]}
            >
              {props.text?.stepCaps ?? `STEP ${props.step}`}
            </Text>
          </HStack>
          <Text modifiers={[font({ design: 'serif', size: 17 }), lineLimit(1)]}>{props.title}</Text>
          <Text modifiers={[font({ size: 13 }), foregroundStyle('#666660'), lineLimit(1), minimumScaleFactor(0.6)]}>
            {caption}
          </Text>
        </VStack>
        <Spacer />
        {countdown(34, 116)}
      </HStack>
    ),
    compactLeading: <Image systemName="timer" color={accent} />,
    compactTrailing: countdown(14, 46),
    minimal: <Image systemName="timer" color={accent} />,
    expandedLeading: <Image systemName="timer" color={accent} modifiers={[padding({ leading: 6 })]} />,
    expandedCenter: <Text modifiers={[font({ design: 'serif', size: 15 }), lineLimit(1)]}>{props.title}</Text>,
    expandedTrailing: countdown(18, 72),
    expandedBottom: (
      <Text modifiers={[font({ size: 13 }), foregroundStyle('#9A9A94'), lineLimit(1), minimumScaleFactor(0.6)]}>
        {`${props.text?.step ?? `Step ${props.step}`} · ${caption}`}
      </Text>
    ),
  };
};

export default createLiveActivity('CookTimerActivity', CookTimerActivity);
