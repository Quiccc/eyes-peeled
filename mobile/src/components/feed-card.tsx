import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { useMyReports } from '@/api/queries';
import type { FeedItem } from '@/api/types';
import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { FitRow, FitText } from '@/components/fit-text';
import { ShareIcon } from '@/components/hunt-icons';
import { Icon } from '@/components/icon';
import { DifficultyPill } from '@/components/pill';
import { ReactionBar } from '@/components/reaction-bar';
import { Block, Bone } from '@/components/skeleton';
import { ThemedText } from '@/components/themed-text';
import { Edge, Radius, Spacing } from '@/constants/theme';
import { openPlayerMenu } from '@/features/safety/safety-menu';
import { useTheme } from '@/hooks/use-theme';
import { useFormat } from '@/lib/format';

type Props = {
  item: FeedItem;
  /** Hide the author row (e.g. on that user's own profile) */
  hideAuthor?: boolean;
  onBlocked?: () => void;
  /** Show a "Share" button. Only pass this for the signed-in user's own finds. */
  onShare?: () => void;
  /** Show a ⋯ button beside Share (your own finds: "Report wrong result"). */
  onMore?: () => void;
};

export function FeedCard({ item, hideAuthor, onBlocked, onShare, onMore }: Props) {
  const fmt = useFormat();
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  // Keeps what the player already reported in the cache, so the ⋯ menu shows it as reported.
  useMyReports();
  // The bare card shows the whole photo at its own width-to-height ratio, learned once it loads.
  const [ratio, setRatio] = useState<number>();

  return (
    <View
      style={[
        styles.card,
        hideAuthor && styles.cardBare,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}>
      {!hideAuthor && (
        <View style={styles.header}>
          <Link href={{ pathname: '/user/[userId]', params: { userId: item.user.id } }} asChild>
            <Pressable style={styles.author} accessibilityRole="link">
              <Avatar user={item.user} size={36} />
              <ThemedText style={styles.name} numberOfLines={1}>
                {fmt.displayName(item.user)}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" style={styles.time}>
                · {fmt.timeAgo(item.createdAt)}
              </ThemedText>
            </Pressable>
          </Link>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('user.moreOptions')}
            onPress={() =>
              // The friends feed only shows friends' finds.
              openPlayerMenu({
                user: item.user,
                friend: true,
                photo: { submissionId: item.submissionId, imageUrl: item.imageUrl, word: item.word },
                onBlocked,
              })
            }
            style={({ pressed }) => [styles.more, { opacity: pressed ? 0.6 : 1 }]}>
            <Icon name="more" size={22} color={theme.textSecondary} />
          </Pressable>
        </View>
      )}
      <Image
        source={item.imageUrl}
        style={[
          styles.photo,
          hideAuthor && ratio ? { aspectRatio: Math.max(ratio, TALLEST_RATIO) } : null,
          { backgroundColor: theme.backgroundSelected },
        ]}
        // A photo taller than the cap is shrunk to fit whole, with side bars, rather than cropped.
        contentFit={hideAuthor && ratio && ratio < TALLEST_RATIO ? 'contain' : 'cover'}
        transition={200}
        onLoad={
          hideAuthor
            ? ({ source }) => {
                if (source.width > 0 && source.height > 0) setRatio(source.width / source.height);
              }
            : undefined
        }
      />
      <FindFooter key={i18n.language} item={item} bare={!!hideAuthor} />
      {/* The bare card is the player's own find on their profile: reactions are shown, not given. */}
      {(!hideAuthor || hasReactions(item)) && (
        <View style={hideAuthor ? styles.reactionsBare : styles.reactions}>
          <ReactionBar item={item} readOnly={hideAuthor} />
        </View>
      )}
      {(onShare || onMore) && (
        <View style={styles.share}>
          {onShare && (
            <Button
              size="small"
              variant="secondary"
              iconNode={<ShareIcon size={16} />}
              title={t('share.share')}
              onPress={onShare}
              style={styles.shareButton}
            />
          )}
          {onMore && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('user.moreOptions')}
              onPress={onMore}
              style={({ pressed }) => [styles.more, { opacity: pressed ? 0.6 : 1 }]}>
              <Icon name="more" size={22} color={theme.textSecondary} />
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

/**
 * The bare card with a Share button (your own finds on your profile) while it loads. It is built from the
 * card's own parts with sample content hidden under pulsing bones, so it is exactly as tall as the real card.
 */

/**
 * Level pill, word and points in one row. When a long level name leaves the word too little room
 * (Spanish "GUARDABOSQUES" + "MONOPATÍN"), the pill moves above the word instead of shrinking it to
 * nothing. Keyed by language so a switch starts over in the one-row layout.
 */
function FindFooter({ item, bare }: { item: FeedItem; bare: boolean }) {
  const fmt = useFormat();
  const { t } = useTranslation();
  const theme = useTheme();
  const [stacked, setStacked] = useState(false);
  // One way only: stacking gives the word more room, which would otherwise flip it straight back.
  const onScale = useCallback((scale: number) => {
    if (scale < STACK_BELOW) setStacked(true);
  }, []);

  const pill = <DifficultyPill difficulty={item.difficulty} style={stacked ? undefined : styles.pill} />;
  const word = (
    <FitText
      align="left"
      minScale={0.6}
      onScale={stacked ? undefined : onScale}
      containerStyle={stacked ? undefined : styles.wordFit}
      style={[styles.word, styles.wordBare]}>
      {fmt.displayWord(item.word)}
    </FitText>
  );

  return (
    <View style={[styles.footer, bare ? styles.footerBare : styles.footerFeed]}>
      {stacked ? (
        <View style={styles.stack}>
          {/* A long level name on a narrow screen: the pill shrinks to its column rather than pushing the score off. */}
          <FitRow minScale={0.6}>{pill}</FitRow>
          {word}
        </View>
      ) : (
        <>
          {pill}
          {word}
        </>
      )}
      {bare ? (
        <ThemedText type="small" themeColor="textSecondary">
          <ThemedText type="smallBold">{t('format.plusPoints', { count: item.points })}</ThemedText>
          {item.rank ? ` · ${fmt.ordinal(item.rank)}` : ''}
        </ThemedText>
      ) : (
        <View style={styles.score}>
          <ThemedText
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[styles.scorePoints, { color: theme.successText }]}>
            {t('format.plusPoints', { count: item.points })}
          </ThemedText>
          {item.rank ? (
            <ThemedText type="small" themeColor="textSecondary" style={[styles.time, styles.rankText]}>
              {t('format.nthFinder', { rank: fmt.ordinal(item.rank) })}
            </ThemedText>
          ) : null}
        </View>
      )}
    </View>
  );
}

const hasReactions = (item: FeedItem) => Object.values(item.reactions.counts).some((n) => (n ?? 0) > 0);

/** The bare card's photo is never taller than 4:5 (width:height), so a 9:16 find doesn't fill the screen. */
const TALLEST_RATIO = 4 / 5;

/** Below this font scale the word reads as cramped, so the pill moves above it. */
const STACK_BELOW = 0.8;

export function FeedCardSkeleton() {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={t('profile.loadingFinds')}
      style={[styles.card, styles.cardBare, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <Block style={styles.photo} />
      <View style={[styles.footer, styles.footerBare]}>
        <Bone radius={Radius.pill}>
          <DifficultyPill difficulty="easy" />
        </Bone>
        <View style={styles.wordSlot}>
          <Bone style={styles.wordBone}>
            <ThemedText style={[styles.word, styles.wordBare]} numberOfLines={1}>
              WORD
            </ThemedText>
          </Bone>
        </View>
      </View>
      <View style={styles.share}>
        <Bone radius={14} style={styles.shareButton}>
          <Button size="small" variant="secondary" iconNode={<ShareIcon size={16} />} title={t('share.share')} />
        </Bone>
        <View style={styles.more} />
      </View>
    </View>
  );
}

// Two sizes, as in the design: with the author (Friends feed), and bare on a profile. The feed photo is a
// 4:3 crop; the bare photo starts at 4:3 and then takes the image's own ratio (no taller than 4:5), so none
// of it is cut off.
const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    borderWidth: 2,
    borderBottomWidth: Edge.card,
    overflow: 'hidden',
  },
  cardBare: {
    borderBottomWidth: Edge.button,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    paddingHorizontal: Spacing.two + 4,
    paddingTop: Spacing.two + 2,
    paddingBottom: Spacing.two + 2,
    paddingRight: 6,
  },
  author: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  name: {
    flexShrink: 1,
    fontWeight: 900,
  },
  time: {
    lineHeight: 16,
  },
  rankText: {
    textAlign: 'right',
  },
  more: {
    width: 44,
    height: 44,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photo: {
    width: '100%',
    aspectRatio: 4 / 3,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.two + 4,
  },
  /** The pill hugs the top of its row by default; here it sits on the word's centre line. */
  pill: {
    alignSelf: 'center',
  },
  footerFeed: {
    gap: Spacing.two + 2,
    paddingHorizontal: 14,
  },
  // Capped so a long rank line ("4.º en encontrarla") wraps instead of squeezing the word.
  score: {
    alignItems: 'flex-end',
    maxWidth: '40%',
  },
  scorePoints: {
    fontWeight: 900,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  footerBare: {
    gap: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
  },
  word: {
    flex: 1,
    fontWeight: 900,
    letterSpacing: 0.5,
  },
  /** Centred like the pill: FitText's box stretches by default, which would pin the word to the top of a row made taller by the two-line score. */
  wordFit: {
    flex: 1,
    alignSelf: 'center',
  },
  stack: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
    gap: Spacing.one,
  },
  wordBare: {
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: 1,
  },
  reactions: {
    paddingHorizontal: 14,
    paddingBottom: Spacing.two + 4,
    marginTop: -Spacing.one,
  },
  reactionsBare: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two + 4,
    marginTop: -Spacing.one,
  },
  share: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two + 4,
    paddingBottom: Spacing.two + 4,
  },
  shareButton: {
    flex: 1,
  },
  wordSlot: {
    flex: 1,
  },
  wordBone: {
    alignSelf: 'flex-start',
  },
});
