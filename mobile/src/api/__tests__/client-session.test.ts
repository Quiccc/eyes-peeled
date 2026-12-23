// Only a rejected refresh token ends the session. A rate limit, an outdated build or a server error doesn't.

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void mockStore.set(k, v),
  deleteItemAsync: async (k: string) => void mockStore.delete(k),
}));

process.env.EXPO_PUBLIC_API_URL = 'https://api.test';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { request, setAuthFailureListener } = require('../client') as typeof import('../client');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const tokens = require('@/auth/token-store') as typeof import('@/auth/token-store');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { isUpdateRequired } = require('@/lib/update-required') as typeof import('@/lib/update-required');

/** The access token has expired (401), and the refresh gets this answer. */
function refreshAnswers(status: number, code: string) {
  globalThis.fetch = jest.fn(async (url: string) => {
    const refresh = url.endsWith('/auth/refresh');
    return new Response(JSON.stringify(refresh ? { code, message: 'msg' } : { code: 'unauthorized', message: 'expired' }), {
      status: refresh ? status : 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as unknown as typeof fetch;
}

describe('an expired access token', () => {
  const listener = jest.fn();

  beforeEach(async () => {
    listener.mockReset();
    setAuthFailureListener(listener);
    await tokens.saveTokens({ accessToken: 'access', refreshToken: 'refresh' });
  });

  it.each([
    [429, 'rate_limited'],
    [503, 'server_error'],
  ])('keeps the session when the refresh gets a %i', async (status, code) => {
    refreshAnswers(status, code);
    await expect(request('/me')).rejects.toMatchObject({ status, code });
    expect(tokens.getTokens()).not.toBeNull();
    expect(listener).not.toHaveBeenCalled();
    expect(isUpdateRequired()).toBe(false);
  });

  it.each([400, 401])('signs out when the refresh token is rejected (%i)', async (status) => {
    refreshAnswers(status, 'unauthorized');
    await expect(request('/me')).rejects.toMatchObject({ status: 401 });
    expect(tokens.getTokens()).toBeNull();
    expect(listener).toHaveBeenCalledWith();
  });

  it('keeps the session and asks for an update when the build is too old', async () => {
    refreshAnswers(426, 'upgrade_required');
    await expect(request('/me')).rejects.toMatchObject({ status: 426 });
    expect(tokens.getTokens()).not.toBeNull();
    expect(listener).not.toHaveBeenCalled();
    expect(isUpdateRequired()).toBe(true);
  });
});
