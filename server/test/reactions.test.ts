import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Daily, FeedItem, Reactions, UserProfile } from '@shared/types';

import { jpeg, startTestServer, type TestServer } from './helpers';

let t: TestServer;
beforeEach(async () => {
  t = await startTestServer({ ADMIN_TOKEN: 'admin-secret' });
});
afterEach(() => t.close());

type Player = Awaited<ReturnType<TestServer['signIn']>>;
const admin = { Authorization: 'Bearer admin-secret' };

async function find(p: Player): Promise<string> {
  const words = ((await t.http().get('/daily').set(p.auth)).body as Daily).words;
  const res = await t.http().post(`/words/${words[0]!.id}/submissions`).set(p.auth).attach('photo', jpeg(), 'p.jpg');
  expect(res.body.status).toBe('valid');
  return res.body.id as string;
}

async function befriend(a: Player, b: Player) {
  await t.http().post('/friends/requests').set(a.auth).send({ userId: b.id });
  await t.http().post('/friends/requests').set(b.auth).send({ userId: a.id });
}

const react = (p: Player, id: string, kind: string) =>
  t.http().put(`/submissions/${id}/reaction`).set(p.auth).send({ kind });
const unreact = (p: Player, id: string) => t.http().delete(`/submissions/${id}/reaction`).set(p.auth);
const feed = async (p: Player) => (await t.http().get('/feed/today').set(p.auth)).body as FeedItem[];
const myFinds = async (p: Player) => ((await t.http().get('/me/profile').set(p.auth)).body as UserProfile).today;

describe('reactions', () => {
  it('lets friends react, change and remove their reaction', async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    const c = await t.signIn('cara');
    await befriend(a, b);
    await befriend(a, c);
    const sub = await find(a);

    const res = await react(b, sub, 'fire');
    expect(res.status).toBe(200);
    expect(res.body as Reactions).toEqual({ counts: { fire: 1 }, mine: 'fire' });
    await react(c, sub, 'fire');
    expect((await react(b, sub, 'wow')).body).toEqual({ counts: { fire: 1, wow: 1 }, mine: 'wow' });

    expect((await feed(c))[0]!.reactions).toEqual({ counts: { fire: 1, wow: 1 }, mine: 'fire' });
    // The owner sees the counts on their own finds.
    expect((await myFinds(a))[0]!.reactions).toEqual({ counts: { fire: 1, wow: 1 }, mine: null });

    expect((await unreact(b, sub)).body).toEqual({ counts: { fire: 1 }, mine: null });
    expect((await unreact(b, sub)).status).toBe(200); // nothing left to remove is fine
  });

  it('only lets friends react, and not to their own find or with unknown kinds', async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    const stranger = await t.signIn('sam');
    await befriend(a, b);
    const sub = await find(a);

    expect((await react(stranger, sub, 'fire')).status).toBe(404);
    expect((await react(a, sub, 'fire')).status).toBe(400);
    expect((await react(b, sub, 'heart')).status).toBe(400);
    expect((await react(b, 'nope', 'fire')).status).toBe(404);
    expect((await react(b, '00000000-0000-4000-8000-000000000000', 'fire')).status).toBe(404);
  });

  it("can't react to yesterday's finds", async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    await befriend(a, b);
    const sub = await find(a);
    t.setNow('2026-11-15T12:00:01Z');
    expect((await react(b, sub, 'fire')).status).toBe(404);
  });

  it('clears reactions when friends part or block, and when a photo is removed', async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    const c = await t.signIn('cara');
    await befriend(a, b);
    await befriend(a, c);
    const sub = await find(a);
    await react(b, sub, 'fire');
    await react(c, sub, 'clap');

    await t.http().post('/blocks').set(a.auth).send({ userId: b.id });
    expect((await myFinds(a))[0]!.reactions.counts).toEqual({ clap: 1 });
    expect((await react(b, sub, 'fire')).status).toBe(404);

    await t.http().delete(`/friends/${c.id}`).set(a.auth);
    expect((await myFinds(a))[0]!.reactions.counts).toEqual({});

    await befriend(a, c);
    await react(c, sub, 'eyes');
    expect((await t.http().post(`/admin/submissions/${sub}/remove`).set(admin)).status).toBeLessThan(300);
    expect((await react(c, sub, 'eyes')).status).toBe(404);
  });

  it("doesn't count banned players' reactions", async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    await befriend(a, b);
    const sub = await find(a);
    await react(b, sub, 'laugh');
    await t.http().post(`/admin/users/${b.id}/ban`).set(admin);
    expect((await myFinds(a))[0]!.reactions.counts).toEqual({});
  });
});
