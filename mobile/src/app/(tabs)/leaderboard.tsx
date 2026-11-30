import { useInfiniteQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '@/api/endpoints';
import type { LeaderboardEntry, LeaderboardScope } from '@/api/types';
import { useAuth } from '@/auth/auth-provider';
import { Button } from '@/components/button';
import { ScreenState } from '@/components/empty-state';
import { FitText } from '@/components/fit-text';
import { Icon } from '@/components/icon';
import { FreshMonthArt, RaceFriendsArt, UnpluggedTrophyArt } from '@/components/illustrations/ranks-art';
import { QueryState } from '@/components/query-state';
import { SegmentedControl } from '@/components/segmented-control';
import { FindHuntersIcon } from '@/components/hunt-icons';
import { HuntCameraIcon } from '@/components/tab-icons';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Edge, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { Podium } from '@/features/leaderboard/podium';
import { MyRankBar, RANK_ROW_HEIGHT, RankRow, UnrankedBar } from '@/features/leaderboard/rank-row';
import { usePullRefresh } from '@/hooks/use-pull-refresh';
import { useTheme } from '@/hooks/use-theme';
import { daysUntil, useFormat } from '@/lib/format';
import { isAlone, passGoal } from '@/lib/leaderboard';
import { queryKeys } from '@/lib/query-client';

const SCOPES = ['global', 'friends'] as const satisfies readonly LeaderboardScope[];

const PODIUM_SIZE = 3;
const VIEWABILITY = { itemVisiblePercentThreshold: 60 };

export default function LeaderboardScreen() {
  const fmt = useFormat();
  const { t, i18n } = useTranslation();
  // A long title ("Papan peringkat") next to a long reset chip: put the chip under the title rather than
  // shrinking the title to nothing. Remembered per language, and one way only (stacking frees the room
  // that would otherwise flip it straight back).
  const [stackedFor, setStackedFor] = useState<string | null>(null);
  const stackedHeader = stackedFor === i18n.language;
  const onTitleScale = useCallback(
    (scale: number) => {
      if (scale < 0.75) setStackedFor(i18n.language);
    },
    [i18n.language],
  );
  const { user } = useAuth();
  const router = useRouter();
  const theme = useTheme();
  const [scope, setScope] = useState<LeaderboardScope>('global');
  // Rows on screen, so the pinned bar can step aside while your own row is showing.
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const onViewable = useCallback(({ viewableItems }: { viewableItems: { item: LeaderboardEntry }[] }) => {
    setVisibleIds(viewableItems.map((v) => v.item.user.id));
  }, []);

  const listRef = useRef<FlatList<LeaderboardEntry>>(null);
  // The podium above the rows: its height places every row exactly, so a jump lands where it should.
  const [headerHeight, setHeaderHeight] = useState(0);
  const [jumping, setJumping] = useState(false);

  const query = useInfiniteQuery({
    queryKey: queryKeys.leaderboard(scope),
    queryFn: ({ pageParam }) => api.getLeaderboard({ scope, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const pull = usePullRefresh(() => query.refetch());

  const first = query.data?.pages[0];
  const entries = query.data?.pages.flatMap((p) => p.entries) ?? [];
  const me = first?.me ?? null;
  const top = entries.slice(0, PODIUM_SIZE);
  const rest = entries.slice(PODIUM_SIZE);
  // Replay the podium entrance when the scope or the people on it change, not on every refetch.
  const podiumKey = `${scope}:${top.map((e) => e.user.id).join(',')}`;
  const meOnPodium = !!me && top.some((e) => e.user.id === me.user.id);
  // The friends board always includes you, so "no friends" is a board with only you on it.
  const empty = scope === 'friends' ? isAlone(entries, user?.id, !!query.hasNextPage) : entries.length === 0;
  /** Load pages until the player's own row is in the list, then scroll it to the middle of the screen. */
  const jumpToMe = async () => {
    if (!me || jumping) return;
    setJumping(true);
    try {
      let loaded = entries;
      let more = query.hasNextPage;
      while (!loaded.some((e) => e.user.id === me.user.id) && more) {
        const next = await query.fetchNextPage();
        loaded = next.data?.pages.flatMap((p) => p.entries) ?? loaded;
        more = next.hasNextPage;
      }
      const index = loaded.slice(PODIUM_SIZE).findIndex((e) => e.user.id === me.user.id);
      if (index >= 0) {
        // Let the list lay out the rows it just received before scrolling into them.
        requestAnimationFrame(() => listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }));
      }
    } finally {
      setJumping(false);
    }
  };

  const showPinned = !!first && !empty && !meOnPodium && !(me && visibleIds.includes(me.user.id));

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView edges={['top']} style={[styles.flex, styles.page]}>
        <View style={styles.header}>
          <View style={[styles.titleRow, stackedHeader && styles.titleStack]}>
            {/* Shrinks so a long title never pushes the reset chip off-screen. */}
            <FitText
              type="title"
              align="left"
              minScale={0.7}
              onScale={stackedHeader ? undefined : onTitleScale}
              containerStyle={stackedHeader ? undefined : styles.title}
              accessibilityRole="header">
              {t('leaderboard.title')}
            </FitText>
            {first && (
              <View
                accessible
                accessibilityLabel={t('leaderboard.resetsA11y', {
                  month: fmt.monthName(first.month),
                  count: daysUntil(first.resetsAt),
                })}
                style={[styles.resetChip, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
                <Icon name="clock" size={15} color={theme.textSecondary} />
                <ThemedText type="smallBold" themeColor="textSecondary">
                  {t('leaderboard.resetsIn')}{' '}
                  <ThemedText type="smallBold">{t('leaderboard.days', { count: daysUntil(first.resetsAt) })}</ThemedText>
                </ThemedText>
              </View>
            )}
          </View>
          <SegmentedControl
            accessibilityLabel={t('leaderboard.scopeA11y')}
            options={SCOPES.map((value) => ({ value, label: t(`leaderboard.scope.${value}`) }))} value={scope} onChange={setScope} height={40} />
        </View>

        <QueryState
          query={query}
          loading={<LeaderboardSkeleton />}
          errorTitle={t('leaderboard.loadError')}
          errorArt={<UnpluggedTrophyArt />}>
          {() =>
            empty ? (
              scope === 'friends' ? (
                <ScreenState
                  art={<RaceFriendsArt />}
                  title={t('leaderboard.friendsEmptyTitle')}
                  hint={t('leaderboard.friendsEmptyHint')}
                  action={
                    <Button
                      title={t('friends.findHunters')}
                      iconNode={<FindHuntersIcon size={20} />}
                      onPress={() => router.navigate('/friends')}
                    />
                  }
                />
              ) : (
                <ScreenState
                  art={<FreshMonthArt />}
                  title={t('leaderboard.freshTitle')}
                  hint={t('leaderboard.freshHint')}
                  action={<Button title={t('leaderboard.startHunting')} iconNode={<HuntCameraIcon size={20} />} onPress={() => router.navigate('/')} />}
                />
              )
            ) : (
              <FlatList
                ref={listRef}
                style={styles.flex}
                data={rest}
                keyExtractor={(e) => e.user.id}
                contentContainerStyle={styles.list}
                getItemLayout={(_, index) => ({
                  length: RANK_ROW_HEIGHT,
                  offset: headerHeight + RANK_ROW_HEIGHT * index,
                  index,
                })}
                ListHeaderComponent={
                  <View style={styles.podium} onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}>
                    <Podium key={podiumKey} entries={top} myId={user?.id} />
                  </View>
                }
                refreshControl={<RefreshControl {...pull} />}
                onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && query.fetchNextPage()}
                onEndReachedThreshold={0.5}
                onViewableItemsChanged={onViewable}
                viewabilityConfig={VIEWABILITY}
                ListFooterComponent={query.isFetchingNextPage ? <ActivityIndicator style={styles.more} /> : undefined}
                renderItem={({ item, index }) => (
                  <RankRow
                    entry={item}
                    mine={item.user.id === user?.id}
                    first={index === 0}
                    last={index === rest.length - 1}
                  />
                )}
              />
            )
          }
        </QueryState>

        {showPinned && (
          <View style={styles.pinned}>
            {me ? <MyRankBar entry={me} goal={passGoal(entries, me, fmt)} onPress={() => void jumpToMe()} busy={jumping} /> : <UnrankedBar onHunt={() => router.navigate('/')} />}
          </View>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

/** First-load placeholder: three podium blocks and the list card. */
function LeaderboardSkeleton() {
  const { t } = useTranslation();
  const theme = useTheme();
  const block = { backgroundColor: theme.backgroundElement, borderColor: theme.border };
  return (
    <View style={styles.skeleton} accessibilityLabel={t('common.loading')}>
      <View style={styles.skeletonPodium}>
        {[132, 164, 120].map((h) => (
          <View key={h} style={[styles.skeletonBlock, block, { height: h }]} />
        ))}
      </View>
      <View style={[styles.skeletonList, block]} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // A phone-width column (content plus its side padding), centred on tablets, foldables and landscape.
  page: {
    width: '100%',
    maxWidth: MaxContentWidth + 2 * Spacing.four,
    alignSelf: 'center',
  },
  header: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
    gap: Spacing.two + 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two + 4,
  },
  title: {
    flex: 1,
  },
  titleStack: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  resetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.two + 4,
    paddingVertical: Spacing.one,
    borderRadius: Radius.pill,
    borderWidth: 2,
    borderBottomWidth: Edge.small,
  },
  podium: {
    marginHorizontal: -Spacing.four,
  },
  list: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.three,
  },
  more: {
    marginVertical: Spacing.three,
  },
  pinned: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
  skeleton: {
    flex: 1,
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
  },
  skeletonPodium: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.two,
  },
  skeletonBlock: {
    flex: 1,
    borderRadius: Radius.md,
    borderWidth: 2,
  },
  skeletonList: {
    flex: 1,
    borderRadius: Radius.lg,
    borderWidth: 2,
    borderBottomWidth: Edge.card,
    opacity: 0.85,
  },
});
