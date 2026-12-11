// A ban ends the session: the server answers 403 `banned` to every signed-in request.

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

const reply = (status: number, body: unknown) =>
  jest.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

describe('a banned account', () => {
  const listener = jest.fn();

  beforeEach(async () => {
    listener.mockReset();
    setAuthFailureListener(listener);
    await tokens.saveTokens({ accessToken: 'access', refreshToken: 'refresh' });
  });

  it('signs out and passes on the server message', async () => {
    globalThis.fetch = reply(403, { code: 'banned', message: 'This account has been suspended.' }) as typeof fetch;
    await expect(request('/me')).rejects.toMatchObject({ status: 403, code: 'banned' });
    expect(tokens.getTokens()).toBeNull();
    expect(listener).toHaveBeenCalledWith({ message: 'This account has been suspended.' });
  });

  it('also when the ban shows up while refreshing an expired session', async () => {
    const answers = [
      { status: 401, body: { code: 'unauthorized', message: 'expired' } },
      { status: 403, body: { code: 'banned', message: 'This account has been suspended.' } },
    ];
    globalThis.fetch = jest.fn(async () => {
      const a = answers.shift()!;
      return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    await expect(request('/me')).rejects.toMatchObject({ status: 403, code: 'banned' });
    expect(tokens.getTokens()).toBeNull();
    expect(listener).toHaveBeenCalledWith({ message: 'This account has been suspended.' });
  });

  it('an ordinary expired session still signs out without the ban message', async () => {
    globalThis.fetch = reply(401, { code: 'unauthorized', message: 'expired' }) as typeof fetch;
    await expect(request('/me')).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledWith();
  });

  it('keeps the session for any other 403', async () => {
    globalThis.fetch = reply(403, { code: 'forbidden', message: 'Premium only.' }) as typeof fetch;
    await expect(request('/daily')).rejects.toMatchObject({ code: 'forbidden' });
    expect(tokens.getTokens()).not.toBeNull();
    expect(listener).not.toHaveBeenCalled();
  });

  it('leaves a refused sign-in to the sign-in screen', async () => {
    globalThis.fetch = reply(403, { code: 'banned', message: 'This account has been suspended.' }) as typeof fetch;
    await expect(request('/auth/signin', { method: 'POST', body: {}, anonymous: true })).rejects.toMatchObject({ code: 'banned' });
    expect(listener).not.toHaveBeenCalled();
  });
});
