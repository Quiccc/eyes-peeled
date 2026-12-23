import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';

/**
 * Whether this player agreed that their photos are sent to a third-party AI (Anthropic's Claude) to be checked.
 * Apple (guideline 5.1.2(i)) wants this disclosed and agreed to before the first photo is sent. Kept per account
 * on each device. If what is sent, or to whom, changes, raise the version so everyone is asked again.
 */
const keyFor = (userId: string) => `aiConsent.v1.${userId}`;

/** Agreed since the app started: still counts if saving failed, so the notice can't come back on every word. */
const agreedNow = new Set<string>();

/** Unreadable storage counts as not agreed: asking twice is better than sending a photo without permission. */
export async function hasAiConsent(userId: string): Promise<boolean> {
  if (agreedNow.has(userId)) return true;
  try {
    return (await SecureStore.getItemAsync(keyFor(userId))) === '1';
  } catch {
    return false;
  }
}

/** Remember the agreement. Never throws. */
export async function saveAiConsent(userId: string): Promise<void> {
  agreedNow.add(userId);
  try {
    await SecureStore.setItemAsync(keyFor(userId), '1');
  } catch (e) {
    console.warn('Could not save AI consent', e);
  }
}

/** `agreed` is null while it is being read. */
export function useAiConsent(userId: string) {
  const [agreed, setAgreed] = useState<boolean | null>(() => (agreedNow.has(userId) ? true : null));

  useEffect(() => {
    let current = true;
    void hasAiConsent(userId).then((value) => {
      if (current) setAgreed(value);
    });
    return () => {
      current = false;
    };
  }, [userId]);

  const agree = useCallback(() => {
    setAgreed(true);
    void saveAiConsent(userId);
  }, [userId]);

  return { agreed, agree };
}
