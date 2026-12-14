import { Image } from 'expo-image';
import type { ComponentRef, Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { EyesPeeledLogo } from '@/components/eyes-peeled-logo';
import { Colors, FontFamily } from '@/constants/theme';
import { useFormat } from '@/lib/format';

import type { ShareFind } from './types';

/** Logical size, 4:5 (suits Instagram and most feeds). Captured at SHARE_CAPTURE_WIDTH px wide. */
export const SHARE_CARD_WIDTH = 324;
export const SHARE_CARD_HEIGHT = 405;
export const SHARE_CAPTURE_WIDTH = 1080;

/** The light palette, fixed: the shared image looks the same whether the app is in light or dark mode. */
const C = Colors.light;

type Props = {
  find: ShareFind;
  onImageLoad?: () => void;
  ref?: Ref<ComponentRef<typeof View>>;
};

/** The image people share: a chunky white card edged in the word's difficulty color, with the photo inset. */
export function ShareCard({ find, onImageLoad, ref }: Props) {
  const fmt = useFormat();
  const { t, i18n } = useTranslation();
  const d = find.difficulty;

  return (
    <View ref={ref} collapsable={false} style={[styles.card, { borderColor: C[d] }]}>
      <View style={styles.photoBox}>
        <Image source={find.imageUri} style={styles.photo} contentFit="cover" transition={0} onLoad={onImageLoad} />
      </View>
      <View style={styles.info}>
        <View style={styles.row}>
          <View style={styles.tags}>
            <View style={[styles.pill, { backgroundColor: C[`${d}Bg`] }]}>
              <Text style={[styles.text, styles.pillText, { color: C[`${d}Text`] }]}>{fmt.difficultyLabel(d).toLocaleUpperCase(i18n.language)}</Text>
            </View>
            <Text style={[styles.text, styles.muted]} numberOfLines={1}>
              {fmt.shortDate(find.foundAt)}
            </Text>
          </View>
          <Text style={[styles.text, styles.points]}>{t('format.plusPoints', { count: find.points })}</Text>
        </View>
        <Text style={[styles.text, styles.word]} numberOfLines={1} adjustsFontSizeToFit>
          {fmt.displayWord(find.word)}
        </Text>
        <View style={styles.row}>
          <Text style={[styles.text, styles.muted]} numberOfLines={1}>
            {find.rank ? t('share.nthHunter', { rank: fmt.ordinal(find.rank) }) : t('share.foundToday')}
          </Text>
          <View style={styles.brand}>
            <EyesPeeledLogo size={24} edge={2} animated={false} style={styles.logoEdge} />
            <Text style={[styles.text, styles.brandText]}>Eyes Peeled</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

/** Logical size of the Story image, 9:16. Captured at SHARE_CAPTURE_WIDTH px wide (1080×1920). */
export const SHARE_STORY_WIDTH = 360;
export const SHARE_STORY_HEIGHT = 640;

/** The Story image: the same card, centred on the app's cream ground with the logo above and the site below. */
export function ShareStory({ find, onImageLoad, ref }: Props) {
  return (
    <View ref={ref} collapsable={false} style={styles.story}>
      <View style={styles.storyHeader}>
        <EyesPeeledLogo size={64} edge={5} animated={false} style={styles.logoEdge} />
        <Text style={[styles.text, styles.storyTitle]}>Eyes Peeled</Text>
      </View>
      <ShareCard find={find} onImageLoad={onImageLoad} />
      <Text style={[styles.text, styles.storySite]}>eyespeeled.app</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: SHARE_CARD_WIDTH,
    height: SHARE_CARD_HEIGHT,
    backgroundColor: C.backgroundElement,
    borderRadius: 24,
    borderWidth: 2,
    borderBottomWidth: 6,
    padding: 10,
    gap: 10,
  },
  photoBox: {
    flex: 1,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: C.backgroundSelected,
  },
  photo: {
    flex: 1,
  },
  info: {
    paddingHorizontal: 6,
    paddingBottom: 2,
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  text: {
    fontFamily: FontFamily,
    color: C.text,
    fontWeight: 700,
  },
  /** Difficulty pill and the date beside it; the date gives way first on a narrow row. */
  tags: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 999,
  },
  pillText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: 900,
    letterSpacing: 0.5,
  },
  points: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: 900,
    fontVariant: ['tabular-nums'],
    color: C.successText,
  },
  word: {
    fontSize: 32,
    lineHeight: 36,
    fontWeight: 900,
    letterSpacing: 1,
  },
  muted: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
    color: C.textSecondary,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  /** The logo's darker bottom edge follows the app theme; the shared image always uses the light one. */
  logoEdge: {
    backgroundColor: C.tintEdge,
  },
  brandText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: 900,
  },
  story: {
    width: SHARE_STORY_WIDTH,
    height: SHARE_STORY_HEIGHT,
    backgroundColor: C.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
  },
  storyHeader: {
    alignItems: 'center',
    gap: 8,
  },
  storyTitle: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: 900,
  },
  storySite: {
    fontSize: 15,
    lineHeight: 20,
    color: C.textSecondary,
  },
});
