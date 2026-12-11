import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import type { FeedItem } from '@/api/types';
import { Icon } from '@/components/icon';
import { DifficultyPill } from '@/components/pill';
import { ThemedText } from '@/components/themed-text';
import { Edge, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useFormat } from '@/lib/format';

/**
 * One find as a compact tile for a two-column grid: photo, tier pill and points, then the word.
 * `onMore` adds a ⋯ button over the photo's corner (another player's find: report, block...).
 */
export function FindTile({ item, onMore, moreLabel }: { item: FeedItem; onMore?: () => void; moreLabel?: string }) {
  const fmt = useFormat();
  const { t } = useTranslation();
  const theme = useTheme();
  const word = fmt.displayWord(item.word);
  return (
    <View style={[styles.tile, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <View
        accessible
        accessibilityLabel={[
          word,
          t('format.points', { count: item.points }),
          ...(item.rank ? [t('format.nthFinder', { rank: fmt.ordinal(item.rank) })] : []),
        ].join(', ')}>
        <Image
          source={item.imageUrl}
          style={[styles.photo, { backgroundColor: theme.backgroundSelected }]}
          contentFit="cover"
          transition={200}
        />
        <View style={styles.caption}>
          <View style={styles.meta}>
            <DifficultyPill difficulty={item.difficulty} style={styles.pill} />
            <ThemedText type="smallBold" style={[styles.points, { color: theme.successText }]}>
              +{item.points}
            </ThemedText>
          </View>
          <ThemedText style={styles.word} numberOfLines={2}>
            {word}
          </ThemedText>
        </View>
      </View>
      {onMore && (
        // Outside the tile's accessible group, so screen readers reach it as its own button.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={moreLabel}
          hitSlop={6}
          onPress={onMore}
          style={({ pressed }) => [styles.more, { opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="more" size={20} color="#FFFFFF" />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: Edge.button,
    overflow: 'hidden',
  },
  more: {
    position: 'absolute',
    top: Spacing.two,
    right: Spacing.two,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  photo: {
    width: '100%',
    height: 150,
  },
  caption: {
    gap: Spacing.one,
    paddingHorizontal: 10,
    paddingTop: Spacing.two,
    paddingBottom: 10,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  // A long tier name ("GUARDABOSQUES") shrinks rather than pushing the points out of the tile.
  pill: {
    flexShrink: 1,
    paddingHorizontal: Spacing.two,
  },
  points: {
    flexShrink: 0,
    fontVariant: ['tabular-nums'],
  },
  word: {
    fontWeight: 900,
    letterSpacing: 0.5,
  },
});
