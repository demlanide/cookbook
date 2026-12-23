import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Dimensions, Keyboard, Platform, type View } from 'react-native';

/**
 * How much of a view that ends at the bottom of the screen the open keyboard covers, 0 when it's
 * closed. Android may already have shrunk the window for the keyboard, so there it's measured.
 */
export function useKeyboardOverlap(ref: RefObject<ComponentRef<typeof View> | null>) {
  const [height, setHeight] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillChangeFrame' : 'keyboardDidShow', (e) => {
      // Where it will end up, not its height: it can also leave by sliding below the edge without a "hide".
      if (ios) return setHeight(Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY));
      // After the window has settled, if it was going to resize.
      timer.current = setTimeout(
        () => ref.current?.measureInWindow((_x, y, _w, h) => setHeight(Math.max(0, y + h - e.endCoordinates.screenY))),
        60,
      );
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      if (timer.current) clearTimeout(timer.current);
      setHeight(0);
    });
    return () => {
      show.remove();
      hide.remove();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [ref]);
  return height;
}
