import { router } from 'expo-router';

/**
 * Back to the previous screen, or to Today when there is none: a screen opened straight from a link
 * (eyespeeled://user/…, an invite) with the app closed has nothing under it, and router.back() would do nothing.
 */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
