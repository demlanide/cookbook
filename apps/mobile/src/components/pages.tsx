import { Children, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreen } from '@/lib/screen';
import { color, space } from '@/theme';

/**
 * A screen's scroll in two parts. On an ordinary iPhone one follows the other; on iPhone Duo open
 * wide they are two pages on either side of the fold, each scrolling by itself: what is read or set
 * once on the left, what is worked with on the right, where the buttons and the field are too.
 */
export function Pages({
  left,
  right,
  gap,
  top,
  bottom,
  ...scroll
}: Omit<ScrollViewProps, 'children' | 'contentContainerStyle' | 'style'> & {
  left: ReactNode;
  right: ReactNode;
  gap: number;
  top: number;
  /** Room at the end, for what floats there. On two pages that is over the right one. */
  bottom: number;
}) {
  const { pages, page } = useScreen();
  const insets = useSafeAreaInsets();
  const content = { paddingTop: top, paddingHorizontal: space.gutter, gap };
  if (!pages)
    return (
      <ScrollView {...scroll} style={styles.page} contentContainerStyle={[content, { paddingBottom: bottom }]}>
        {left}
        {right}
      </ScrollView>
    );
  return (
    <View style={styles.pages}>
      <ScrollView
        {...scroll}
        style={{ flexGrow: 0, flexShrink: 0, width: page }}
        contentContainerStyle={[content, { paddingBottom: insets.bottom + 24 }]}
      >
        {left}
      </ScrollView>
      <ScrollView {...scroll} style={styles.page} contentContainerStyle={[content, { paddingBottom: bottom }]}>
        {right}
      </ScrollView>
    </View>
  );
}

/** A list that takes two columns on a broad page, read across. */
export function Columns({ children }: { children: ReactNode }) {
  const { broad } = useScreen();
  if (!broad) return <View>{children}</View>;
  return (
    <View style={styles.columns}>
      {Children.toArray(children).map((child, i) => (
        <View key={i} style={styles.column}>
          {child}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bg },
  pages: { flex: 1, flexDirection: 'row', backgroundColor: color.bg },
  columns: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24 },
  column: { flexBasis: '45%', flexGrow: 1, maxWidth: '50%' },
});
