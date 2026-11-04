import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

/** A recipe's cover: the saved photo when there is one, otherwise its placeholder color. */
export function RecipeArt({
  imageUri,
  tone,
  style,
  children,
}: {
  imageUri: string | null;
  tone: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  return (
    <View style={[{ backgroundColor: tone, overflow: 'hidden' }, style]}>
      {imageUri && (
        <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      )}
      {children}
    </View>
  );
}
