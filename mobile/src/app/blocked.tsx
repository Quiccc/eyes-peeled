import { useTranslation } from 'react-i18next';
import { FlatList, RefreshControl, StyleSheet } from 'react-native';

import { useBlockedUsers } from '@/api/queries';
import { Button } from '@/components/button';
import { EmptyState, SkeletonRows } from '@/components/empty-state';
import { QueryState } from '@/components/query-state';
import { ThemedView } from '@/components/themed-view';
import { UserRow } from '@/components/user-row';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { confirmUnblock } from '@/features/safety/safety-menu';
import { useUnblockUser } from '@/features/social/use-friend-mutations';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

/** Players you blocked, each with an Unblock button. Reached from Profile → Account. */
export default function BlockedUsersScreen() {
  const { t } = useTranslation();
  const blocked = useBlockedUsers();
  const pull = usePullRefresh(() => blocked.refetch());
  const unblock = useUnblockUser();

  return (
    <ThemedView style={styles.flex}>
      <QueryState query={blocked} loading={<SkeletonRows count={3} />} errorTitle={t('blocked.loadError')}>
        {(list) => (
          <FlatList
            data={list}
            contentInsetAdjustmentBehavior="automatic"
            keyExtractor={(b) => b.user.id}
            contentContainerStyle={styles.content}
            refreshControl={<RefreshControl {...pull} />}
            ListEmptyComponent={
              <EmptyState icon="users" title={t('blocked.emptyTitle')} hint={t('blocked.emptyHint')} />
            }
            renderItem={({ item }) => (
              <UserRow
                user={item.user}
                right={
                  <Button
                    size="small"
                    variant="secondary"
                    title={t('blocked.unblock')}
                    loading={unblock.isPending && unblock.variables === item.user.id}
                    onPress={() => confirmUnblock(item.user, () => unblock.mutate(item.user.id))}
                  />
                }
              />
            )}
          />
        )}
      </QueryState>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth + 2 * Spacing.four,
    alignSelf: 'center',
    padding: Spacing.four,
    gap: Spacing.two,
  },
});
