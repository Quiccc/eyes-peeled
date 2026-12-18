import * as SecureStore from 'expo-secure-store';

/**
 * Whether this device has shown the How to play cards (src/app/how-to-play.tsx). Kept per device, so a
 * player sees them once after installing; Profile → How to play opens them again any time.
 */
const KEY = 'tutorial.seen';

/** True once the cards have been shown here. Unreadable storage counts as seen, so nobody gets them twice. */
export async function hasSeenTutorial(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(KEY)) === '1';
  } catch {
    return true;
  }
}

/** Remember that the cards were shown. Never throws. */
export async function markTutorialSeen(): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY, '1');
  } catch (e) {
    console.warn('Could not save tutorial state', e);
  }
}
