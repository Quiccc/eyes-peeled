import { Platform } from 'react-native';

/** Legal pages linked from the sign-in screen (served from deploy/site/ by Caddy). */
export const TERMS_URL = 'https://eyespeeled.app/terms';
export const PRIVACY_URL = 'https://eyespeeled.app/privacy';

/** The app's numeric Apple ID (App Store Connect → App Information). */
const APP_STORE_ID = '6836483877';

/** Where an update is found: this platform's store page. */
export const STORE_URL =
  Platform.OS === 'android'
    ? 'https://play.google.com/store/apps/details?id=com.eyespeeled.app'
    : `https://apps.apple.com/app/id${APP_STORE_ID}`;

/** The link a player shares to invite friends: opens the app on their profile (deploy/site/add.html otherwise). */
export const inviteUrl = (username: string) => `https://eyespeeled.app/add/${encodeURIComponent(username)}`;
