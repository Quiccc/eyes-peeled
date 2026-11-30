import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { type Href, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useTranslation } from 'react-i18next';

import { invalidateSocial } from '@/api/queries';
import { registerForPush } from '@/features/notifications/push';
import { queryKeys } from '@/lib/query-client';

/** The app route a push opens (the server puts it in `data.url`). Only in-app paths are followed. */
function urlOf(response: Notifications.NotificationResponse | null): string | null {
  if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null;
  const url = response.notification.request.content.data?.url;
  return typeof url === 'string' && url.startsWith('/') ? url : null;
}

/**
 * Push notifications for a signed-in player (`ready`: signed in with a username). Registers this device (again
 * when the language changes), opens the screen a tapped push points to, and refreshes what a push says changed.
 */
export function usePushNotifications(ready: boolean) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { i18n } = useTranslation();
  /** A push tapped before the player was in (e.g. it launched the app onto the sign-in screen). */
  const pending = useRef<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    void registerForPush();
    // Permission can also be granted outside the app (Android's own prompt, the phone's settings): register again
    // whenever the app comes back, so such a device doesn't wait for the next launch. It's one small request.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void registerForPush();
    });
    return () => sub.remove();
  }, [ready, i18n.language]);

  useEffect(() => {
    const open = (url: string | null) => {
      if (!url) return;
      if (!ready) {
        pending.current = url;
        return;
      }
      Notifications.clearLastNotificationResponse();
      router.push(url as Href);
    };
    // The push that launched the app, then any tapped while it runs.
    open(pending.current ?? urlOf(Notifications.getLastNotificationResponse()));
    if (ready) pending.current = null;
    const tapped = Notifications.addNotificationResponseReceivedListener((r) => open(urlOf(r)));
    const received = Notifications.addNotificationReceivedListener(() => {
      invalidateSocial(queryClient);
      queryClient.invalidateQueries({ queryKey: queryKeys.myProfile });
    });
    return () => {
      tapped.remove();
      received.remove();
    };
  }, [ready, router, queryClient]);
}
