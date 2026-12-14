import * as Sharing from 'expo-sharing';
import { useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef, releaseCapture } from 'react-native-view-shot';

import { Button } from '@/components/button';
import { dialog } from '@/components/dialog';
import { ShareIcon } from '@/components/hunt-icons';
import { SegmentedControl } from '@/components/segmented-control';
import { ThemedText } from '@/components/themed-text';
import { Edge, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useFormat } from '@/lib/format';

import {
  SHARE_CAPTURE_WIDTH,
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  SHARE_STORY_HEIGHT,
  SHARE_STORY_WIDTH,
  ShareCard,
  ShareStory,
} from './share-card';
import type { ShareFind } from './types';

type Props = {
  find: ShareFind | null;
  onClose: () => void;
};

/** Preview of the branded card + "Share" → system share sheet (Instagram, WhatsApp, Save image, …). */
function ShareFindSheet({ find, onClose }: Props) {
  const fmt = useFormat();
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  const [format, setFormat] = useState<ShareFormat>('post');
  // Shrink the preview to fit narrow or short windows (small phones, landscape, split-screen), so the buttons
  // under it stay on screen. The capture is unaffected (it renders the image at its own size).
  const availWidth = screenWidth - Spacing.three * 4 - SHEET_BORDER * 2;
  const availHeight = screenHeight - insets.top - insets.bottom - Spacing.three * 2 - sheetChrome(fontScale);
  const scaleOf = (f: ShareFormat) =>
    Math.max(MIN_PREVIEW_SCALE, Math.min(1, availWidth / SIZES[f].width, availHeight / SIZES[f].height));
  const size = SIZES[format];
  const scale = scaleOf(format);
  // As wide as the wider of the two previews, so switching formats doesn't resize the sheet sideways.
  const previewWidth = Math.max(...FORMATS.map((f) => SIZES[f].width * scaleOf(f)));
  const sheetWidth = previewWidth + Spacing.three * 2 + SHEET_BORDER * 2;
  const cardRef = useRef<ComponentRef<typeof View>>(null);
  // Each format mounts its own photo, so wait for the one on screen before capturing it.
  const [loaded, setLoaded] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const loadKey = find ? `${format}:${find.imageUri}` : null;
  const ready = !!find && loaded === loadKey;
  const ShareImage = format === 'post' ? ShareCard : ShareStory;

  const share = async () => {
    if (!cardRef.current || !ready) return;
    setSharing(true);
    let uri: string | null = null;
    try {
      if (!(await Sharing.isAvailableAsync())) {
        dialog.alert(t('share.unavailableTitle'), t('share.unavailableBody'));
        return;
      }
      // PNG keeps the card's rounded corners transparent.
      uri = await captureRef(cardRef, { format: 'png', width: SHARE_CAPTURE_WIDTH, result: 'tmpfile' });
      const fileUri = uri.startsWith('file://') ? uri : `file://${uri}`;
      // Resolves when the share sheet closes — whether the user shared or dismissed it.
      await Sharing.shareAsync(fileUri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('share.shareYourFind') });
      onClose();
    } catch (e) {
      dialog.alert(t('share.failed'), fmt.errorMessage(e));
    } finally {
      if (uri) releaseCapture(uri);
      setSharing(false);
    }
  };

  return (
    <Modal
      visible={!!find}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent>
      <View
        style={[
          styles.root,
          { paddingTop: insets.top + Spacing.three, paddingBottom: insets.bottom + Spacing.three },
        ]}>
        {/* The backdrop sits behind the sheet, so taps on the sheet never reach it. */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={sharing ? undefined : onClose}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
        />
        {find && (
          // A fixed width stops the sheet from being sized to its content: in that pass the
          // Share button's face (flexGrow in Chunky) grew to the screen height.
          <View style={[styles.sheet, { backgroundColor: theme.backgroundElement, borderColor: theme.border, width: sheetWidth }]}>
            <ThemedText type="subtitle" accessibilityRole="header" style={styles.title}>
              {t('share.shareYourFind')}
            </ThemedText>
            <SegmentedControl
              options={FORMATS.map((f) => ({ value: f, label: t(`share.${f}`) }))}
              value={format}
              onChange={setFormat}
              accessibilityLabel={t('share.format')}
            />
            <View style={[styles.preview, { width: size.width * scale, height: size.height * scale }]}>
              <View style={{ transform: [{ scale }], transformOrigin: 'top left' }}>
                <ShareImage key={format} ref={cardRef} find={find} onImageLoad={() => setLoaded(`${format}:${find.imageUri}`)} />
              </View>
              {!ready && <ActivityIndicator style={StyleSheet.absoluteFill} color={theme.textSecondary} />}
            </View>
            <View style={styles.actions}>
              <Button title={t('share.share')} iconNode={<ShareIcon size={20} />} loading={sharing} disabled={!ready} onPress={share} />
              <Button title={t('common.cancel')} variant="ghost" disabled={sharing} onPress={onClose} />
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

/** `const { share, sheet } = useShareFind();` — call share(find), render {sheet} once in the screen. */
export function useShareFind() {
  const [find, setFind] = useState<ShareFind | null>(null);
  return {
    share: (next: ShareFind | null) => {
      if (next) setFind(next);
    },
    sheet: <ShareFindSheet find={find} onClose={() => setFind(null)} />,
  };
}

/** Post: the 4:5 card (feeds). Story: 9:16 (Instagram / WhatsApp Stories). */
type ShareFormat = 'post' | 'story';
const FORMATS: readonly ShareFormat[] = ['post', 'story'];
const SIZES: Record<ShareFormat, { width: number; height: number }> = {
  post: { width: SHARE_CARD_WIDTH, height: SHARE_CARD_HEIGHT },
  story: { width: SHARE_STORY_WIDTH, height: SHARE_STORY_HEIGHT },
};

const SHEET_BORDER = 2;
const SHEET_GAP = 14;
/** The Post / Story switch: SegmentedControl's 44px segments plus its 4px padding and 2px border. */
const FORMAT_SWITCH_HEIGHT = 56;
/** Below this the preview is too small to be worth showing; the sheet would rather overflow a tiny window. */
const MIN_PREVIEW_SCALE = 0.4;

/**
 * The sheet's height without the preview: its padding and borders, the title (one subtitle line), the format
 * switch and the two buttons (52px faces plus edge, growing with the system text size), with the gaps between them.
 */
function sheetChrome(fontScale: number) {
  const fs = Math.min(Math.max(fontScale, 1), 2);
  const title = Math.ceil(26 * fs);
  const button = Math.ceil(52 * Math.max(1, fs * 0.85)) + Edge.button;
  return (
    Spacing.three * 2 + SHEET_BORDER + Edge.card + SHEET_GAP * 3 + title + FORMAT_SWITCH_HEIGHT + button * 2 + Spacing.two
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    // The app's dark ground at 60%.
    backgroundColor: 'rgba(26,20,16,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  sheet: {
    alignSelf: 'center',
    borderRadius: 28,
    borderWidth: SHEET_BORDER,
    borderBottomWidth: Edge.card,
    padding: Spacing.three,
    gap: SHEET_GAP,
  },
  title: {
    textAlign: 'center',
  },
  /** The Story preview is narrower than the sheet: keep it centred. */
  preview: {
    alignSelf: 'center',
  },
  actions: {
    gap: Spacing.two,
  },
});
