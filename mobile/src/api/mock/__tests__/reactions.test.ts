import { mockApi } from '@/api/mock';
import { applyReaction } from '@/features/social/use-reaction';

jest.setTimeout(30_000);

describe('applyReaction (the instant update before the server answers)', () => {
  it('adds, moves and takes back the caller reaction', () => {
    const none = { counts: { fire: 2 }, mine: null };
    const fire = applyReaction(none, 'fire');
    expect(fire).toEqual({ counts: { fire: 3 }, mine: 'fire' });
    expect(applyReaction(fire, 'wow')).toEqual({ counts: { fire: 2, wow: 1 }, mine: 'wow' });
    expect(applyReaction({ counts: { wow: 1 }, mine: 'wow' }, null)).toEqual({ counts: {}, mine: null });
  });
});

describe('mock reactions', () => {
  beforeAll(async () => {
    await mockApi.signIn({ provider: 'google', idToken: 'x' } as never);
  });

  it("reacts to a friend's find and shows it in the feed", async () => {
    const [first] = await mockApi.getFeedToday();
    expect(first).toBeDefined();
    const after = await mockApi.setReaction(first!.submissionId, 'clap');
    expect(after.mine).toBe('clap');
    expect(after).toEqual(applyReaction(first!.reactions, 'clap'));
    const again = (await mockApi.getFeedToday()).find((f) => f.submissionId === first!.submissionId)!;
    expect(again.reactions).toEqual(after);
    expect(await mockApi.clearReaction(first!.submissionId)).toEqual(first!.reactions);
  });

  it("refuses finds that aren't a friend's today", async () => {
    await expect(mockApi.setReaction('nope', 'fire')).rejects.toMatchObject({ status: 404 });
  });
});

describe('mock notification settings', () => {
  it('starts all on and keeps changes', async () => {
    expect(await mockApi.getNotificationPrefs()).toEqual({
      daily: true,
      friendRequests: true,
      leaderboard: true,
      reactions: true,
      streak: true,
      friendActivity: true,
    });
    expect((await mockApi.updateNotificationPrefs({ leaderboard: false })).leaderboard).toBe(false);
    expect((await mockApi.getNotificationPrefs()).leaderboard).toBe(false);
  });
});
