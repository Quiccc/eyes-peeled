import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '@/api/client';
import { api } from '@/api/endpoints';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { SquintSearchArt } from '@/components/illustrations/friends-art';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { takePendingInvite } from '@/features/social/pending-invite';
import { queryKeys } from '@/lib/query-client';
import { useFormat } from '@/lib/format';

/** An invite link (eyespeeled.app/add/<username>): look the player up, then show their profile with Add Friend. */
export default function InviteScreen() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const router = useRouter();
  const { username } = useLocalSearchParams<{ username: string }>();
  const lookup = useQuery({
    queryKey: [...queryKeys.usersAll, 'by-username', username],
    queryFn: () => api.getUserByUsername(username),
    retry: false,
  });
  const userId = lookup.data?.user.id;

  // This link is being opened now, so it mustn't open again after a later sign-in.
  useEffect(() => {
    takePendingInvite();
  }, []);

  useEffect(() => {
    if (!userId) return;
    router.replace({ pathname: '/user/[userId]', params: { userId } });
  }, [router, userId]);

  const notFound = lookup.error instanceof ApiError && lookup.error.status === 404;
  const home = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={[styles.flex, styles.center]}>
        {lookup.error ? (
          <EmptyState
            art={<SquintSearchArt />}
            title={notFound ? t('invite.notFoundTitle') : t('errors.somethingWrong')}
            hint={notFound ? t('invite.notFoundHint', { username }) : fmt.errorMessage(lookup.error)}
            action={<Button title={t('invite.goHome')} variant="secondary" onPress={home} />}
          />
        ) : (
          <ActivityIndicator size="large" />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { justifyContent: 'center', padding: Spacing.four },
});
