import * as SecureStore from 'expo-secure-store';

import { hasSeenTutorial, markTutorialSeen } from '../tutorial';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
  };
});

describe('tutorial', () => {
  it('is unseen until it is marked, then stays seen', async () => {
    expect(await hasSeenTutorial()).toBe(false);
    await markTutorialSeen();
    expect(await hasSeenTutorial()).toBe(true);
  });

  it('counts unreadable storage as seen, so nobody gets the cards twice', async () => {
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('keystore locked'));
    expect(await hasSeenTutorial()).toBe(true);
  });

  it('never throws when it cannot save', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('disk full'));
    await expect(markTutorialSeen()).resolves.toBeUndefined();
    warn.mockRestore();
  });
});
