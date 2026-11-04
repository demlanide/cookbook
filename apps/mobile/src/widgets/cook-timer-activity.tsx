import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, padding } from '@expo/ui/swift-ui/modifiers';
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
};

/**
 * Lock Screen and Dynamic Island for a running cook-mode timer. iOS counts the time down
 * itself, so it stays right with the app closed. Widget rules: no hooks, no outside values.
 */
const CookTimerActivity = (props: CookTimerProps) => {
  'widget';
  const accent = '#9C4126';
  const range = { lower: new Date(props.startedAt), upper: new Date(props.endsAt) };
  const clock = props.pausedAt ? (
    <Text modifiers={[font({ design: 'serif', size: 34 }), foregroundStyle('#111111')]}>{props.pausedAt}</Text>
  ) : (
    <Text timerInterval={range} countsDown modifiers={[font({ design: 'serif', size: 34 })]} />
  );
  const caption = props.pausedAt
    ? `Paused · ${props.label}`
    : props.others > 0
      ? `${props.label} · ${props.others} more running`
      : props.label;
  return {
    banner: (
      <HStack modifiers={[padding({ all: 16 })]}>
        <VStack alignment="leading">
          <Text modifiers={[font({ weight: 'semibold', size: 11 }), foregroundStyle(accent)]}>
            {`LADLE · STEP ${props.step}`}
          </Text>
          <Text modifiers={[font({ design: 'serif', size: 17 })]}>{props.title}</Text>
          <Text modifiers={[font({ size: 13 }), foregroundStyle('#666660')]}>{caption}</Text>
        </VStack>
        <Spacer />
        {clock}
      </HStack>
    ),
    compactLeading: <Image systemName="timer" color={accent} />,
    compactTrailing: props.pausedAt ? (
      <Text>{props.pausedAt}</Text>
    ) : (
      <Text timerInterval={range} countsDown modifiers={[font({ size: 14 })]} />
    ),
    minimal: <Image systemName="timer" color={accent} />,
    expandedLeading: <Image systemName="timer" color={accent} />,
    expandedCenter: <Text modifiers={[font({ design: 'serif', size: 15 })]}>{props.title}</Text>,
    expandedTrailing: props.pausedAt ? (
      <Text>{props.pausedAt}</Text>
    ) : (
      <Text timerInterval={range} countsDown modifiers={[font({ size: 18 })]} />
    ),
    expandedBottom: <Text modifiers={[font({ size: 13 })]}>{`Step ${props.step} · ${caption}`}</Text>,
  };
};

export default createLiveActivity('CookTimerActivity', CookTimerActivity);
