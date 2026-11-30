import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, AppState, Linking, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { api } from '@/api/endpoints';
import type { NotificationPrefs } from '@/api/types';
import { Button } from '@/components/button';
import { dialog } from '@/components/dialog';
import { QueryState } from '@/components/query-state';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Edge, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { pushPermission, requestPushPermission } from '@/features/notifications/push';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/lib/format';
import { tap } from '@/lib/haptics';
import { queryKeys } from '@/lib/query-client';

const ROWS = [
  { key: 'daily', title: 'notifications.daily', hint: 'notifications.dailyHint' },
  { key: 'streak', title: 'notifications.streak', hint: 'notifications.streakHint' },
  { key: 'friendRequests', title: 'notifications.friendRequests', hint: 'notifications.friendRequestsHint' },
  { key: 'leaderboard', title: 'notifications.leaderboard', hint: 'notifications.leaderboardHint' },
  { key: 'reactions', title: 'notifications.reactions', hint: 'notifications.reactionsHint' },
  { key: 'friendActivity', title: 'notifications.friendActivity', hint: 'notifications.friendActivityHint' },
] as const satisfies readonly { key: keyof NotificationPrefs; title: string; hint: string }[];

/** Profile → Notifications: the phone's permission, and which pushes the server sends. */
export default function NotificationsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const queryClient = useQueryClient();
  const prefs = useQuery({ queryKey: queryKeys.notificationPrefs, queryFn: api.getNotificationPrefs });
  const permission = usePermission();

  const update = useMutation({
    mutationFn: (patch: Partial<NotificationPrefs>) => api.updateNotificationPrefs(patch),
    onMutate: (patch) => {
      const before = queryClient.getQueryData<NotificationPrefs>(queryKeys.notificationPrefs);
      if (before) queryClient.setQueryData(queryKeys.notificationPrefs, { ...before, ...patch });
      return before;
    },
    onSuccess: (next) => queryClient.setQueryData(queryKeys.notificationPrefs, next),
    onError: (e, _patch, before) => {
      if (before) queryClient.setQueryData(queryKeys.notificationPrefs, before);
      dialog.alert(t('errors.somethingWrong'), errorMessage(e));
    },
  });

  const turnOn = async () => {
    // The system dialog can be shown only once; after a "Don't allow" only the phone's settings can change it.
    if (permission.status === 'denied') await Linking.openSettings();
    else await requestPushPermission();
    await permission.refresh();
  };

  return (
    <ThemedView style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        {permission.status !== null && permission.status !== 'granted' && (
          <View style={[styles.group, styles.off, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
            <ThemedText type="smallBold">{t('notifications.offTitle')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t(permission.status === 'denied' ? 'notifications.offHintDenied' : 'notifications.offHint')}
            </ThemedText>
            <Button
              title={t(permission.status === 'denied' ? 'notifications.openSettings' : 'notifications.turnOn')}
              onPress={() => void turnOn()}
            />
          </View>
        )}
        <QueryState
          query={prefs}
          inScrollView
          errorTitle={t('notifications.loadFailed')}
          loading={<ActivityIndicator style={styles.loader} />}>
          {(p) => (
            <View style={[styles.group, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
              {ROWS.map((row, i) => (
                <View key={row.key} style={[styles.row, i > 0 && { borderTopWidth: 2, borderTopColor: theme.border }]}>
                  <View style={styles.text}>
                    <ThemedText>{t(row.title)}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t(row.hint)}
                    </ThemedText>
                  </View>
                  <Switch
                    value={p[row.key]}
                    onValueChange={(value) => {
                      tap();
                      update.mutate({ [row.key]: value });
                    }}
                    trackColor={{ true: theme.tint, false: theme.border }}
                    accessibilityLabel={t(row.title)}
                  />
                </View>
              ))}
            </View>
          )}
        </QueryState>
      </ScrollView>
    </ThemedView>
  );
}

/** The phone's notification permission, checked again whenever the app comes back (e.g. from Settings). */
function usePermission() {
  const query = useQuery({ queryKey: ['push-permission'], queryFn: pushPermission, gcTime: 0 });
  const { refetch } = query;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refetch();
    });
    return () => sub.remove();
  }, [refetch]);
  return { status: query.data ?? null, refresh: refetch };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    padding: Spacing.four,
    gap: Spacing.three,
    alignSelf: 'center',
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  group: {
    borderRadius: Radius.lg,
    borderWidth: 2,
    borderBottomWidth: Edge.button,
    overflow: 'hidden',
  },
  loader: {
    marginTop: Spacing.four,
  },
  off: {
    padding: Spacing.four,
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    minHeight: 64,
    paddingVertical: Spacing.three,
  },
  text: {
    flex: 1,
    gap: 2,
  },
});
