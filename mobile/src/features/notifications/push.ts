import Constants from 'expo-constants';
import { getCalendars } from 'expo-localization';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { api } from '@/api/endpoints';
import { dialog } from '@/components/dialog';
import { t } from '@/i18n';

/**
 * Push notifications: permission, this device's Expo push token, and the Android channels the server's
 * pushes use (server/src/services/push.ts CHANNEL_FOR). Every function here is best-effort and never throws:
 * a phone without Google Play services, or a simulator, just gets no pushes.
 */

// Show pushes that arrive while the app is open, too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/** The token registered for the signed-in player, so sign-out can remove it. */
let registeredToken: string | null = null;

/** Android shows nothing for a channel the app hasn't created, and asks for permission only once one exists. */
async function createChannels() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('daily', {
    name: t('notifications.channelDaily'),
    importance: AndroidImportance.DEFAULT,
  });
  await Notifications.setNotificationChannelAsync('social', {
    name: t('notifications.channelSocial'),
    importance: AndroidImportance.HIGH,
  });
}

export async function pushPermission(): Promise<Notifications.PermissionStatus | null> {
  try {
    return (await Notifications.getPermissionsAsync()).status;
  } catch {
    return null;
  }
}

/**
 * Send this device's push token to the server, if the player allowed notifications. Call after sign-in and
 * when the language changes: the server writes pushes in the language the token was registered with, and
 * times reminders by the time zone sent along.
 */
export async function registerForPush(): Promise<void> {
  try {
    if ((await pushPermission()) !== 'granted') return;
    await createChannels();
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    // The time zone keeps reminders (e.g. "your streak ends soon") out of the night.
    const timeZone = getCalendars()[0]?.timeZone ?? undefined;
    await api.registerPushToken({ token, platform: Platform.OS === 'ios' ? 'ios' : 'android', timeZone });
    registeredToken = token;
  } catch (e) {
    if (__DEV__) console.warn('push registration failed', e);
  }
}

/** Remove this device from the account. Call before the session ends (sign-out needs the access token). */
export async function unregisterForPush(): Promise<void> {
  const token = registeredToken;
  registeredToken = null;
  if (!token) return;
  try {
    await api.unregisterPushToken(token);
  } catch {
    // The server also forgets tokens Expo reports as gone.
  }
}

const ASKED_KEY = 'push.askedAt';
/** After "Not now", ask again no sooner than this. */
const ASK_AGAIN_MS = 7 * 86_400_000;

/**
 * Explain what notifications are for before the system dialog, at a moment they make sense (after a find,
 * after sending a friend request), never at launch. The system dialog can be shown only once, so it's kept
 * for players who said yes here.
 */
export async function maybeAskForPush(reason: 'find' | 'friend'): Promise<void> {
  try {
    if ((await pushPermission()) !== 'undetermined') return;
    const askedAt = Number(await SecureStore.getItemAsync(ASKED_KEY)) || 0;
    if (Date.now() - askedAt < ASK_AGAIN_MS) return;
    await SecureStore.setItemAsync(ASKED_KEY, String(Date.now()));
    const yes = await new Promise<boolean>((resolve) =>
      dialog.alert(
        t('notifications.askTitle'),
        t(reason === 'find' ? 'notifications.askAfterFind' : 'notifications.askAfterFriend'),
        [
          { text: t('notifications.notNow'), style: 'cancel', onPress: () => resolve(false) },
          { text: t('notifications.turnOn'), onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    );
    if (!yes) return;
    await createChannels();
    if ((await Notifications.requestPermissionsAsync()).status === 'granted') await registerForPush();
  } catch {
    // never block the game on this
  }
}

/** Ask for permission from the settings screen (the player tapped "Turn on"). Returns whether it's on now. */
export async function requestPushPermission(): Promise<boolean> {
  try {
    await createChannels();
    const granted = (await Notifications.requestPermissionsAsync()).status === 'granted';
    if (granted) await registerForPush();
    return granted;
  } catch {
    return false;
  }
}
