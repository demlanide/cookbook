import { useWindowDimensions } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * A short screen: iPhone SE-sized (667pt), and how iPhone apps run on iPad (375×667, scaled up).
 * Screens drop decorative height there so the controls keep room.
 */
export function useCompact() {
  return useWindowDimensions().height < 740;
}

/** Side insets on an upright iPhone are zero; iPhone Duo's strip is far wider than this. */
const STRIP_MIN = 40;

/** The clock stands a little closer to the page than the middle of the strip; what's under it does too. */
export const STRIP_EDGE = 11;

/**
 * The shape of the screen (or the sheet) this is in. An ordinary iPhone is one page with nothing at
 * its sides. iPhone Duo closed, and open lying wide, keeps the clock and the camera in a strip down
 * one side: the tabs and the page's buttons go there too, below them. Open wide it is two pages,
 * one on each side of the fold; open upright it is one broad page.
 */
export function useScreen() {
  const frame = useSafeAreaFrame();
  const insets = useSafeAreaInsets();
  const side = insets.right >= STRIP_MIN ? 'right' : insets.left >= STRIP_MIN ? 'left' : null;
  const width = frame.width - insets.left - insets.right;
  const pages = frame.width >= 800;
  return {
    /** Which side the strip is on, if there is one. */
    side: side as 'left' | 'right' | null,
    /** Its width. */
    strip: side ? insets[side] : 0,
    /** Where it's free, below the clock (and the camera, on the outer screen). */
    stripTop: frame.width >= 600 ? 116 : 172,
    /** Two pages side by side, split at the fold. */
    pages,
    /** Width of the first page, or of the only one. Whole points: the week strip pages by it. */
    page: pages ? Math.round(frame.width / 2) - insets.left : width,
    /** One page, but broad: room for more columns. */
    broad: !pages && width >= 600,
  };
}

/** Air above a page with the clock at its side: puts its first line level with the clock. */
const SIDE_TOP = 24;

/** Air above a page opened as a sheet, with no clock over it: its buttons stand as far from the top as from the side. */
const SHEET_TOP = 12;

/** Where a page starts: below the clock, or, with the clock at the side or in a sheet, a little off the edge. */
export function useTop() {
  const { top } = useSafeAreaInsets();
  return Math.max(top, useScreen().side ? SIDE_TOP : SHEET_TOP);
}

/** Keeps what reads best narrow (forms, a few buttons) from stretching over a broad screen. */
export function useNarrow() {
  const { pages, broad } = useScreen();
  return pages || broad ? ({ width: '100%', maxWidth: 560, alignSelf: 'center' } as const) : undefined;
}
