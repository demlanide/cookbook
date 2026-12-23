import { Text, type TextProps } from 'react-native';

/**
 * A text that is one line in English and stays one line in every language: a longer translation
 * gets smaller letters instead of a second line. For buttons, labels, column names and short titles;
 * paragraphs, and names people typed in themselves, are a plain Text.
 */
export function Line({ style, ...rest }: TextProps) {
  return (
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} {...rest} style={[{ flexShrink: 1 }, style]} />
  );
}
