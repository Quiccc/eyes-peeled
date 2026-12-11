import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import type { Daily } from '@shared/types';

import { adminActions, users } from '../src/db/schema';
import type { AdminPlayerDetail, AdminPlayerRow } from '../src/dto/admin';
import { jpeg, startTestServer, type TestServer } from './helpers';

const ADMIN = { Authorization: 'Bearer test-admin-token' };

let t: TestServer;
const start = async () => {
  t = await startTestServer({ ADMIN_TOKEN: 'test-admin-token' });
  return t;
};
afterEach(() => t.close());

type Player = Awaited<ReturnType<TestServer['signIn']>>;

const list = async (query: Record<string, string | number> = {}) => {
  const res = await t.http().get('/admin/players').query(query).set(ADMIN);
  expect(res.status).toBe(200);
  return res.body as AdminPlayerRow[];
};
const names = async (query: Record<string, string | number> = {}) => (await list(query)).map((p) => p.username);
const detail = async (id: string) => (await t.http().get(`/admin/players/${id}`).set(ADMIN)).body as AdminPlayerDetail;

async function find(p: Player) {
  const word = ((await t.http().get('/daily').set(p.auth)).body as Daily).words[0]!;
  const res = await t.http().post(`/words/${word.id}/submissions`).set(p.auth).attach('photo', jpeg(), 'p.jpg');
  expect(res.body.status).toBe('valid');
  return res.body as { id: string };
}

describe('admin players list', () => {
  it('is hidden without the admin token', async () => {
    await start();
    expect((await t.http().get('/admin/players')).status).toBe(404);
    expect((await t.http().get(`/admin/players/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await t.http().post(`/admin/users/${crypto.randomUUID()}/reset-username`)).status).toBe(404);
  });

  it('searches by username, name and id', async () => {
    await start();
    const alex = await t.signIn('alex');
    await t.signIn('bob');
    await t.signIn('bobby_tables');
    expect((await names()).sort()).toEqual(['alex', 'bob', 'bobby_tables']);
    expect((await names({ q: 'BOB' })).sort()).toEqual(['bob', 'bobby_tables']);
    expect(await names({ q: '@alex' })).toEqual(['alex']);
    // `_` is a character here, not a LIKE wildcard.
    expect(await names({ q: 'y_t' })).toEqual(['bobby_tables']);
    expect(await names({ q: 'b_b' })).toEqual([]);
    expect(await names({ q: alex.id.toUpperCase() })).toEqual(['alex']);
  });

  it('filters banned, premium and reported players', async () => {
    await start();
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    const c = await t.signIn('cara');
    await t.http().post(`/admin/users/${b.id}/ban`).set(ADMIN);
    await t.ctx.db.update(users).set({ isPremium: true }).where(eq(users.id, c.id));
    await t.http().post('/reports').set(c.auth).send({ userId: a.id, reason: 'offensive_name' });

    expect(await names({ filter: 'banned' })).toEqual(['bob']);
    expect(await names({ filter: 'premium' })).toEqual(['cara']);
    const reported = await list({ filter: 'reported' });
    expect(reported.map((p) => p.username)).toEqual(['alex']);
    expect(reported[0]!.openReports).toBe(1);
    expect((await t.http().get('/admin/players').query({ filter: 'nope' }).set(ADMIN)).status).toBe(400);
  });

  it('pages 50 at a time', async () => {
    await start();
    for (let i = 0; i < 52; i++) await t.signIn(`player${i}`, { username: false });
    const first = await list();
    const second = await list({ offset: 50 });
    expect(first).toHaveLength(50);
    expect(second).toHaveLength(2);
    expect(new Set([...first, ...second].map((p) => p.id)).size).toBe(52);
  });
});

describe('admin player detail', () => {
  it("shows the player's finds, points, streak, photos and reports", async () => {
    await start();
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    const photo = await find(a);
    await t.http().post('/friends/requests').set(a.auth).send({ userId: b.id });
    await t.http().post('/friends/requests').set(b.auth).send({ userId: a.id });
    await t.http().post('/reports').set(b.auth).send({ submissionId: photo.id, reason: 'cheating' });
    await t.http().post('/reports').set(a.auth).send({ userId: b.id, reason: 'spam' });

    const p = await detail(a.id);
    expect(p).toMatchObject({
      id: a.id,
      username: 'alex',
      provider: 'dev',
      finds: 1,
      streak: 1,
      friends: 1,
      openReports: 1,
      reportsAgainst: { open: 1, actioned: 0, dismissed: 0 },
      reportsFiled: 1,
      bannedAt: null,
    });
    expect(p.points).toBeGreaterThan(0);
    expect(p.monthPoints).toBe(p.points);
    expect(p.lastFindAt).not.toBeNull();
    expect(p.lastSeenAt).not.toBeNull();
    expect(p.recentSubmissions).toHaveLength(1);
    expect(p.recentSubmissions[0]).toMatchObject({ id: photo.id, status: 'valid', date: '2026-11-14' });
    expect(p.recentSubmissions[0]!.imageUrl).toContain('/files/');

    // Removing the photo shows on the page.
    await t.http().post(`/admin/submissions/${photo.id}/remove`).set(ADMIN);
    expect((await detail(a.id)).recentSubmissions[0]).toMatchObject({ status: 'removed', points: 0 });
  });

  it('is a 404 for an unknown player and a 400 for a bad id', async () => {
    await start();
    expect((await t.http().get(`/admin/players/${crypto.randomUUID()}`).set(ADMIN)).status).toBe(404);
    expect((await t.http().get('/admin/players/not-a-uuid').set(ADMIN)).status).toBe(400);
  });
});

describe('reset username', () => {
  it('makes the player pick a new name, and keeps the old one from everyone for a while', async () => {
    await start();
    const a = await t.signIn('rudename');
    const b = await t.signIn('bob');

    expect((await t.http().post(`/admin/users/${a.id}/reset-username`).set(ADMIN)).status).toBe(204);
    expect((await t.http().get('/me').set(a.auth)).body.username).toBeNull();
    expect((await detail(a.id)).username).toBeNull();

    // Held: neither someone else nor the player themself can take it.
    expect((await t.http().patch('/me').set(b.auth).send({ username: 'rudename' })).status).toBe(409);
    expect((await t.http().patch('/me').set(a.auth).send({ username: 'rudename' })).status).toBe(409);
    // A new name right away, with no rename cooldown.
    expect((await t.http().patch('/me').set(a.auth).send({ username: 'nicename' })).status).toBe(200);

    const all = await t.ctx.db.select({ path: adminActions.path }).from(adminActions);
    expect(all.map((x) => x.path)).toContain(`/admin/users/${a.id}/reset-username`);
  });

  it('is a 404 for an unknown player', async () => {
    await start();
    expect((await t.http().post(`/admin/users/${crypto.randomUUID()}/reset-username`).set(ADMIN)).status).toBe(404);
  });
});
