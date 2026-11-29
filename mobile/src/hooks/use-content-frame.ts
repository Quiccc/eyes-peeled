import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaxContentHeight, MaxContentWidth } from '@/constants/theme';

/**
 * The live window's usable size and the frame content should fit in. Updates on rotation, split-screen and
 * folding (Android 16 ignores the portrait lock on large screens, so any window shape can happen).
 *
 * - `usableHeight`: window height minus the top and bottom safe-area insets.
 * - `fillHeight`: how tall a screen that fills the height should be: the usable height, capped.
 * - `maxWidth`: the content column's width cap.
 */
export function useContentFrame() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const usableHeight = Math.max(0, height - insets.top - insets.bottom);
  return {
    width,
    usableHeight,
    fillHeight: Math.min(usableHeight, MaxContentHeight),
    maxWidth: MaxContentWidth,
  };
}
