import { useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { FullWindowOverlay } from 'react-native-screens';
import { scheduleOnRN } from 'react-native-worklets';

import { ActionSheetPanel } from '@/components/action-sheet';
import { Spacing } from '@/constants/theme';

import { AlertCard } from './alert-card';
import { close, dismiss, finishClose, getState, subscribe, type DialogEntry } from './dialog-store';

const IN_MS = 200;
const OUT_MS = 140;

/**
 * Renders the dialog from `dialog.alert` / `dialog.menu`. Mounted once, in the root layout.
 * iOS: a full-window overlay, above native modal screens (Premium) and other React Native modals (the
 * share sheet), without UIKit's one-presented-controller-at-a-time rule tripping when a dialog opens
 * as another closes. Android: a transparent Modal, which is its own window above the rest; back = cancel.
 */
export function DialogHost() {
  const { current, closing } = useSyncExternalStore(subscribe, getState);
  if (!current) return null;

  // Keyed by entry, so the next dialog in line animates in fresh.
  const layer = <DialogLayer key={current.id} entry={current} closing={closing} />;
  if (Platform.OS === 'ios') return <FullWindowOverlay>{layer}</FullWindowOverlay>;
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={dismiss}>
      {layer}
    </Modal>
  );
}

function DialogLayer({ entry, closing }: { entry: DialogEntry; closing: boolean }) {
  const { t } = useTranslation();
  const progress = useSharedValue(0);
  const menu = entry.kind === 'menu';

  useEffect(() => {
    if (closing) {
      progress.value = withTiming(0, { duration: OUT_MS, easing: Easing.in(Easing.quad) }, (finished) => {
        if (finished) scheduleOnRN(finishClose);
      });
    } else {
      progress.value = withTiming(1, { duration: IN_MS, easing: Easing.out(Easing.cubic) });
    }
  }, [closing, progress]);

  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const panelStyle = useAnimatedStyle(() =>
    menu
      ? { opacity: progress.value, transform: [{ translateY: (1 - progress.value) * 48 }] }
      : { opacity: progress.value, transform: [{ scale: 0.92 + 0.08 * progress.value }] },
  );

  return (
    <View style={[styles.root, menu ? styles.bottom : styles.centre]} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel={t('common.closeMenu')}
          onPress={dismiss}
        />
      </Animated.View>
      <Animated.View style={[styles.panel, panelStyle]} pointerEvents={closing ? 'none' : 'auto'}>
        {entry.kind === 'menu' ? (
          <ActionSheetPanel
            title={entry.title}
            items={entry.items}
            onSelect={(item) => close(item.onPress)}
            onCancel={() => close()}
          />
        ) : (
          <AlertCard
            title={entry.title}
            message={entry.message}
            buttons={entry.buttons}
            onPress={(b) => close(b.onPress)}
          />
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    // Phone-width and centred on wide windows (tablets, foldables, landscape).
    alignItems: 'center',
  },
  centre: {
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  bottom: {
    justifyContent: 'flex-end',
    paddingHorizontal: Spacing.two,
  },
  scrim: {
    backgroundColor: 'rgba(26, 20, 16, 0.45)',
  },
  panel: {
    width: '100%',
    alignItems: 'center',
  },
});
