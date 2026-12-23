import * as SecureStore from 'expo-secure-store';

import { hasAiConsent, saveAiConsent } from '../ai-consent';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
  };
});

describe('AI consent', () => {
  it('is asked for once per account', async () => {
    expect(await hasAiConsent('ann')).toBe(false);
    await saveAiConsent('ann');
    expect(await hasAiConsent('ann')).toBe(true);
    expect(await hasAiConsent('bob')).toBe(false);
  });

  it('is saved for the next launch', async () => {
    await saveAiConsent('cleo');
    let relaunched!: typeof import('../ai-consent');
    jest.isolateModules(() => {
      jest.doMock('expo-secure-store', () => SecureStore);
      relaunched = jest.requireActual('../ai-consent');
    });
    expect(await relaunched.hasAiConsent('cleo')).toBe(true);
    expect(await relaunched.hasAiConsent('dan')).toBe(false);
  });

  it('counts unreadable storage as not agreed', async () => {
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('keystore locked'));
    expect(await hasAiConsent('eve')).toBe(false);
  });

  it('holds until the app closes when it cannot be saved', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('disk full'));
    await expect(saveAiConsent('finn')).resolves.toBeUndefined();
    expect(await hasAiConsent('finn')).toBe(true);
    warn.mockRestore();
  });
});
