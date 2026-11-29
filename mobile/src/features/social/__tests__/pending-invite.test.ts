import { mockApi } from '@/api/mock';
import { redirectSystemPath } from '@/app/+native-intent';
import { inviteUsername, takePendingInvite } from '@/features/social/pending-invite';

describe('invite links', () => {
  it('reads the username from every form of the link', () => {
    expect(inviteUsername('https://eyespeeled.app/add/Alex_1')).toBe('alex_1');
    expect(inviteUsername('eyespeeled://add/alex')).toBe('alex');
    expect(inviteUsername('/add/alex/')).toBe('alex');
    expect(inviteUsername('/add/alex?utm=x')).toBe('alex');
    expect(inviteUsername('/user/123')).toBeNull();
    expect(inviteUsername('/add/')).toBeNull();
  });

  it('remembers an incoming invite once, and leaves other links alone', () => {
    expect(redirectSystemPath({ path: 'https://eyespeeled.app/add/Sam', initial: true })).toBe('/add/sam');
    expect(takePendingInvite()).toBe('sam');
    expect(takePendingInvite()).toBeNull();
    expect(redirectSystemPath({ path: '/hunt/1', initial: false })).toBe('/hunt/1');
    expect(takePendingInvite()).toBeNull();
  });
});

jest.setTimeout(30_000);

describe('mock lookup by username', () => {
  it('finds a fixture player and 404s an unknown one', async () => {
    await mockApi.signIn({ provider: 'google', idToken: 'x' } as never);
    expect((await mockApi.getUserByUsername('Taylor')).user.username).toBe('taylor');
    await expect(mockApi.getUserByUsername('nobody')).rejects.toMatchObject({ status: 404 });
  });
});
