import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { invalidateSocial, useMyReports, useUserProfile } from '@/api/queries';
import type { FeedItem, UserProfile } from '@/api/types';
import { Button } from '@/components/button';
import { dialog } from '@/components/dialog';
import { EmptyState } from '@/components/empty-state';
import { FindTile } from '@/components/find-tile';
import { Icon, type IconName } from '@/components/icon';
import { LockedPhotosArt, SleepyBinocularsArt, SnappedBadgeArt } from '@/components/illustrations/hunter-art';
import { ProfileHeader } from '@/components/profile-header';
import { ProfileStats } from '@/components/profile-stats';
import { QueryState } from '@/components/query-state';
import { SectionLabel } from '@/components/section-label';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { openPlayerMenu } from '@/features/safety/safety-menu';
import { useFriendAction, useRespondFriendRequest } from '@/features/social/use-friend-mutations';
import { usePressGuard } from '@/hooks/use-press-guard';
import { useTheme } from '@/hooks/use-theme';
import { useFormat } from '@/lib/format';
import { goBack } from '@/lib/navigation';

export default function UserProfileScreen() {
  const fmt = useFormat();
  const { t } = useTranslation();
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const queryClient = useQueryClient();
  const profile = useUserProfile(userId);
  const p = profile.data;
  // Keeps what the player already reported in the cache, so the ⋯ menu shows it as reported.
  useMyReports();

  const refresh = () => invalidateSocial(queryClient);

  /** The shared player menu (features/safety/safety-menu.ts); with `photo` for one of their finds. */
  const openMenu = (p: UserProfile, photo?: FeedItem) =>
    openPlayerMenu({
      user: p.user,
      friend: p.friendStatus === 'friends',
      blocked: p.friendStatus === 'blocked',
      photo: photo && { submissionId: photo.submissionId, imageUrl: photo.imageUrl, word: photo.word },
      onRemoveFriend: p.friendStatus === 'friends' ? () => confirmRemove(p) : undefined,
      onBlocked: () => {
        refresh();
        goBack();
      },
      onUnblocked: refresh,
    });

  const action = useFriendAction();
  const confirmRemove = (p: UserProfile) =>
    dialog.alert(t('user.removeTitle', { name: fmt.displayName(p.user) }), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('user.remove'), style: 'destructive', onPress: () => action.mutate(p) },
    ]);

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView edges={['top']} style={[styles.flex, styles.page]}>
        {/* The app's own header bar: back and the options menu. The hunter's name sits in the hero below. */}
        <View style={styles.header}>
          <HeaderButton icon="chevron-left" label={t('common.back')} size={24} onPress={goBack} />
          {p ? (
            <HeaderButton icon="more" label={t('user.moreOptions')} size={22} onPress={() => p && openMenu(p)} />
          ) : (
            <View style={styles.headerButton} />
          )}
        </View>

        <QueryState
          query={profile}
          loading={<ActivityIndicator style={styles.loader} />}
          errorTitle={t('user.loadError')}
          errorArt={<SnappedBadgeArt />}>
          {(p) => (
            <ScrollView contentContainerStyle={styles.content}>
              <View style={styles.hero}>
                <ProfileHeader user={p.user} ring="hue" centered />
                <RelationshipAction profile={p} />
              </View>

              <ProfileStats profile={p} strip />

              <View style={styles.section}>
                <View style={styles.sectionHead}>
                  <SectionLabel>{t('user.todaysFinds')}</SectionLabel>
                  {p.friendStatus === 'friends' && p.today.length > 0 && (
                    <ThemedText type="smallBold" themeColor="textSecondary">
                      {t('friends.findsCount', { count: p.today.length })}
                    </ThemedText>
                  )}
                </View>
                {p.friendStatus !== 'friends' ? (
                  <EmptyState
                    boxed
                    art={<LockedPhotosArt />}
                    title={t('user.photosForFriends')}
                    hint={p.friendStatus === 'blocked' ? t('user.blockedHint') : t('user.becomeFriendsHint')}
                  />
                ) : p.today.length === 0 ? (
                  <EmptyState boxed art={<SleepyBinocularsArt />} title={t('user.nothingYet')} />
                ) : (
                  <FindsGrid items={p.today} onMore={(item) => openMenu(p, item)} />
                )}
              </View>
            </ScrollView>
          )}
        </QueryState>
      </SafeAreaView>
    </ThemedView>
  );
}

/** What you can do about this hunter right now, under their name. Rarer actions live in the ⋯ menu. */
function RelationshipAction({ profile: p }: { profile: UserProfile }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const action = useFriendAction();
  const respond = useRespondFriendRequest();

  switch (p.friendStatus) {
    case 'friends':
      return (
        <View style={[styles.chip, { backgroundColor: theme.easyBg }]}>
          <Icon name="check" size={16} color={theme.easyText} />
          <ThemedText type="smallBold" style={{ color: theme.easyText }}>
            {t('friends.status.friends')}
          </ThemedText>
        </View>
      );
    case 'blocked':
      return (
        <View style={[styles.chip, { backgroundColor: theme.hardBg }]}>
          <ThemedText type="smallBold" style={{ color: theme.hardText }}>
            {t('friends.status.blocked')}
          </ThemedText>
        </View>
      );
    case 'none':
      return (
        <Button
          title={t('user.addFriend')}
          icon="person-add"
          loading={action.isPending}
          onPress={() => action.mutate(p)}
          style={styles.wide}
        />
      );
    case 'outgoing':
      return (
        <Button
          title={t('user.requestedCancel')}
          icon="clock"
          variant="secondary"
          loading={action.isPending}
          onPress={() => action.mutate(p)}
          style={styles.wide}
        />
      );
    case 'incoming':
      return (
        <View style={styles.pair}>
          <Button
            title={t('friends.decline')}
            variant="secondary"
            loading={respond.isPending}
            disabled={action.isPending || !p.requestId}
            onPress={() => p.requestId && respond.mutate({ id: p.requestId, action: 'decline' })}
            style={styles.flex}
          />
          <Button
            title={t('friends.accept')}
            icon="check"
            loading={action.isPending}
            disabled={respond.isPending}
            onPress={() => action.mutate(p)}
            style={styles.flex}
          />
        </View>
      );
  }
}

/** Today's finds two to a row. */
function FindsGrid({ items, onMore }: { items: FeedItem[]; onMore: (item: FeedItem) => void }) {
  const { t } = useTranslation();
  const rows: FeedItem[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={row[0].submissionId} style={styles.gridRow}>
          {row.map((item) => (
            <FindTile key={item.submissionId} item={item} onMore={() => onMore(item)} moreLabel={t('user.moreOptions')} />
          ))}
          {row.length === 1 && <View style={styles.flex} />}
        </View>
      ))}
    </View>
  );
}

function HeaderButton({ icon, label, size, onPress }: { icon: IconName; label: string; size: number; onPress: () => void }) {
  const guard = usePressGuard();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={guard(onPress)}
      style={({ pressed }) => [styles.headerButton, { opacity: pressed ? 0.6 : 1 }]}>
      <Icon name={icon} size={size} />
    </Pressable>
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
    height: 56,
    paddingHorizontal: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loader: { marginTop: Spacing.six },
  content: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.six,
    gap: 20,
  },
  hero: {
    alignItems: 'center',
    gap: Spacing.three,
  },
  chip: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
  },
  wide: {
    alignSelf: 'stretch',
  },
  pair: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: Spacing.two + 4,
  },
  section: {
    gap: Spacing.two + 2,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  grid: {
    gap: Spacing.two + 4,
  },
  gridRow: {
    flexDirection: 'row',
    gap: Spacing.two + 4,
  },
});
