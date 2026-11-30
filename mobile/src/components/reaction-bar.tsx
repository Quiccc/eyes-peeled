import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import type { FeedItem, ReactionKind } from '@/api/types';
import { dialog } from '@/components/dialog';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useSetReaction } from '@/features/social/use-reaction';
import { useTheme } from '@/hooks/use-theme';
import { tap } from '@/lib/haptics';
import { errorMessage } from '@/lib/format';

/** Same order and keys as the server's reactionKinds (server/src/domain/enums.ts). */
export const REACTION_EMOJI: Record<ReactionKind, string> = {
  fire: '🔥',
  eyes: '👀',
  laugh: '😂',
  wow: '😮',
  clap: '👏',
};
const KINDS = Object.keys(REACTION_EMOJI) as ReactionKind[];

type Props = {
  item: FeedItem;
  /** Friends' finds can be reacted to; on your own finds the counts are only shown. */
  readOnly?: boolean;
};

/** A row of emoji under a find. Tap one to react; tap your own again to take it back. */
export function ReactionBar({ item, readOnly }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const setReaction = useSetReaction();
  const { counts, mine } = item.reactions;
  const kinds = readOnly ? KINDS.filter((k) => (counts[k] ?? 0) > 0) : KINDS;
  if (!kinds.length) return null;

  const press = (kind: ReactionKind) => {
    tap();
    setReaction.mutate(
      { submissionId: item.submissionId, kind: mine === kind ? null : kind, before: item.reactions },
      { onError: (e) => dialog.alert(t('reactions.failed'), errorMessage(e)) },
    );
  };

  return (
    <View style={styles.row}>
      {kinds.map((kind) => {
        const n = counts[kind] ?? 0;
        const selected = mine === kind;
        const label = t('reactions.label', { name: t(`reactions.${kind}`), n });
        const chip = (
          <>
            <ThemedText style={styles.emoji}>{REACTION_EMOJI[kind]}</ThemedText>
            {n > 0 && (
              <ThemedText type="smallBold" style={[styles.count, { color: selected ? theme.tabSelected : theme.textSecondary }]}>
                {n}
              </ThemedText>
            )}
          </>
        );
        const chipStyle = [
          styles.chip,
          {
            backgroundColor: selected ? theme.backgroundSelected : theme.background,
            borderColor: selected ? theme.tint : theme.border,
          },
        ];
        return readOnly ? (
          <View key={kind} style={chipStyle} accessible accessibilityLabel={label}>
            {chip}
          </View>
        ) : (
          <Pressable
            key={kind}
            onPress={() => press(kind)}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            hitSlop={4}
            style={({ pressed }) => [chipStyle, pressed && styles.pressed]}>
            {chip}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    minWidth: 44,
    justifyContent: 'center',
    paddingHorizontal: Spacing.two + 2,
    borderRadius: Radius.pill,
    borderWidth: 2,
  },
  pressed: {
    transform: [{ scale: 0.94 }],
  },
  emoji: {
    fontSize: 18,
    lineHeight: 22,
  },
  count: {
    fontVariant: ['tabular-nums'],
  },
});
