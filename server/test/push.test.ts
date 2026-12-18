import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Daily, NotificationPrefs } from '@shared/types';

import { checkReceipts, sendDailyPush } from '../src/services/push';
import { sendMonthlyResults, sendStreakReminders, streakReminderAt } from '../src/services/push-jobs';
import { jpeg, startTestServer, type TestServer } from './helpers';

let t: TestServer;
beforeEach(async () => {
  t = await startTestServer();
});
afterEach(() => t.close());

type Player = Awaited<ReturnType<TestServer['signIn']>>;

const token = (name: string) => `ExponentPushToken[${name}]`;

/** Sign in and register a device named after the player. */
async function withDevice(name: string, locale = 'en', timeZone?: string) {
  const p = await t.signIn(name);
  const res = await t
    .http()
    .put('/me/push-token')
    .set(p.auth)
    .set('Accept-Language', locale)
    .send({ token: token(name), platform: 'android', timeZone });
  expect(res.status).toBe(204);
  return p;
}

async function befriend(a: Player, b: Player) {
  await t.http().post('/friends/requests').set(a.auth).send({ userId: b.id });
  await t.http().post('/friends/requests').set(b.auth).send({ userId: a.id });
}

async function find(p: Player, index = 0) {
  const words = ((await t.http().get('/daily').set(p.auth)).body as Daily).words;
  const res = await t.http().post(`/words/${words[index]!.id}/submissions`).set(p.auth).attach('photo', jpeg(), 'p.jpg');
  expect(res.body.status).toBe('valid');
  return res.body.id as string;
}

const sentTo = async (name: string, url?: string) =>
  (await t.pushes()).filter((m) => m.to === token(name) && (url === undefined || m.data?.url === url));

describe('push tokens and settings', () => {
  it('rejects tokens that are not Expo push tokens', async () => {
    const a = await t.signIn('alex');
    const res = await t.http().put('/me/push-token').set(a.auth).send({ token: 'nope', platform: 'ios' });
    expect(res.status).toBe(400);
  });

  it("keeps a device with its account until that account signs out on it (F1)", async () => {
    const a = await withDevice('alex');
    const b = await t.signIn('bob');
    // Someone else registering alex's token doesn't take alex's notifications.
    expect((await t.http().put('/me/push-token').set(b.auth).send({ token: token('alex'), platform: 'android' })).status).toBe(204);
    await t.http().post('/friends/requests').set(b.auth).send({ userId: a.id });
    expect((await sentTo('alex')).map((m) => m.body)).toEqual(['@bob wants to hunt with you.']);

    // Once alex signs out on the device (the app removes its token), bob can sign in there.
    await t.http().delete('/me/push-token').set(a.auth).send({ token: token('alex') });
    await t.http().put('/me/push-token').set(b.auth).send({ token: token('alex'), platform: 'android' });
    const c = await t.signIn('cara');
    await t.http().post('/friends/requests').set(c.auth).send({ userId: b.id });
    expect((await sentTo('alex')).map((m) => m.body)).toEqual(['@bob wants to hunt with you.', '@cara wants to hunt with you.']);
  });

  it('keeps settings, all on by default', async () => {
    const a = await t.signIn('alex');
    expect((await t.http().get('/me/notifications').set(a.auth)).body).toEqual({
      daily: true,
      friendRequests: true,
      leaderboard: true,
      reactions: true,
      streak: true,
      friendActivity: true,
    } satisfies NotificationPrefs);
    const res = await t.http().patch('/me/notifications').set(a.auth).send({ reactions: false });
    expect(res.body).toMatchObject({ daily: true, reactions: false });
    expect((await t.http().get('/me/notifications').set(a.auth)).body.reactions).toBe(false);
    expect((await t.http().patch('/me/notifications').set(a.auth).send({ spam: true })).status).toBe(400);
  });
});

describe('friend pushes', () => {
  it('tells the other player about a request and an accept, in their language', async () => {
    const a = await withDevice('alex');
    const b = await withDevice('bob', 'de');
    await t.http().post('/friends/requests').set(a.auth).send({ userId: b.id });
    const [req] = await sentTo('bob');
    expect(req).toMatchObject({ title: 'Neue Freundschaftsanfrage', data: { url: '/friends' }, channelId: 'social' });

    await t.http().post('/friends/requests').set(b.auth).send({ userId: a.id }); // accepts
    expect((await sentTo('alex')).map((m) => m.data?.url)).toEqual([`/user/${b.id}`]);
  });

  it('sends one request push per sender per day, and none when switched off', async () => {
    const a = await t.signIn('alex');
    const b = await withDevice('bob');
    await t.http().post('/friends/requests').set(a.auth).send({ userId: b.id });
    await t.http().delete(`/friends/${b.id}`).set(a.auth);
    await t.http().post('/friends/requests').set(a.auth).send({ userId: b.id });
    expect(await sentTo('bob')).toHaveLength(1);

    const c = await t.signIn('cara');
    await t.http().patch('/me/notifications').set(b.auth).send({ friendRequests: false });
    await t.http().post('/friends/requests').set(c.auth).send({ userId: b.id });
    expect(await sentTo('bob')).toHaveLength(1);
  });
});

describe('game pushes', () => {
  it('tells friends when a find moves you ahead of them, once a day', async () => {
    const a = await withDevice('alex');
    const b = await withDevice('bob');
    const c = await withDevice('cara');
    await befriend(a, b);
    await befriend(a, c);
    await find(b, 2); // bob: the hard word, far ahead
    await find(c, 0); // cara: the easy word
    await find(a, 1); // alex: the medium word passes cara, not bob
    expect(await sentTo('cara', '/leaderboard')).toHaveLength(1);
    expect(await sentTo('bob', '/leaderboard')).toHaveLength(0);

    await find(c, 2); // cara jumps ahead again
    await find(a, 2); // alex passes her again today: no second push
    expect(await sentTo('cara', '/leaderboard')).toHaveLength(1);
  });

  it('tells friends when you find all of today’s words, once', async () => {
    const a = await t.signIn('alex');
    const b = await withDevice('bob');
    const c = await withDevice('cara');
    await befriend(a, b);
    await befriend(a, c);
    await t.http().patch('/me/notifications').set(c.auth).send({ friendActivity: false });
    await find(a, 0);
    await find(a, 1);
    expect(await sentTo('bob', `/user/${a.id}`)).toHaveLength(0);
    await find(a, 2);
    expect((await sentTo('bob', `/user/${a.id}`)).map((m) => m.title)).toEqual(['@alex finished today’s hunt 🎯']);
    expect(await sentTo('cara', `/user/${a.id}`)).toHaveLength(0);
  });

  it('tells the owner about a new reaction, but not a changed one', async () => {
    const a = await withDevice('alex');
    const b = await t.signIn('bob');
    await befriend(a, b);
    const sub = await find(a);
    await t.http().put(`/submissions/${sub}/reaction`).set(b.auth).send({ kind: 'fire' });
    await t.http().put(`/submissions/${sub}/reaction`).set(b.auth).send({ kind: 'wow' });
    expect((await sentTo('alex', '/profile')).map((m) => m.title)).toEqual(['New reaction 🔥']);
  });
});

describe('daily push and receipts', () => {
  it('sends "new words" once per day, right after the reset', async () => {
    await withDevice('alex');
    const off = await withDevice('bob');
    await t.http().patch('/me/notifications').set(off.auth).send({ daily: false });

    t.setNow('2026-11-15T12:00:30Z');
    expect(await sendDailyPush(t.ctx)).toBe(1);
    expect(await sendDailyPush(t.ctx)).toBe(0);
    expect((await sentTo('alex')).map((m) => m.channelId)).toEqual(['daily']);

    t.setNow('2026-11-16T20:00:00Z'); // the server was down all morning: skip the day
    expect(await sendDailyPush(t.ctx)).toBe(0);
  });

  it('forgets devices Expo says are gone', async () => {
    const a = await withDevice('alex');
    const b = await withDevice('bob');
    const c = await t.signIn('cara');
    t.setPushReply((m) =>
      m.to === token('bob')
        ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }
        : { status: 'ok', id: 'r-alex' },
    );
    await t.http().post('/friends/requests').set(c.auth).send({ userId: a.id });
    await t.http().post('/friends/requests').set(c.auth).send({ userId: b.id });
    await t.pushes();

    // bob's token goes at once; alex's when its receipt says so.
    t.setReceipts({ 'r-alex': { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } } });
    t.setNow('2026-11-14T18:30:00Z');
    await checkReceipts(t.ctx);

    const d = await t.signIn('dan');
    await t.http().post('/friends/requests').set(d.auth).send({ userId: a.id });
    await t.http().post('/friends/requests').set(d.auth).send({ userId: b.id });
    expect(await sentTo('alex')).toHaveLength(1);
    expect(await sentTo('bob')).toHaveLength(1);
  });
});

describe('streak reminders', () => {
  const dayEnd = new Date('2026-11-16T12:00:00Z');

  it('come 3 hours before the reset, or at 21:00 local when that is night', () => {
    expect(streakReminderAt(dayEnd, null).toISOString()).toBe('2026-11-16T09:00:00.000Z');
    expect(streakReminderAt(dayEnd, 'Asia/Tokyo').toISOString()).toBe('2026-11-16T09:00:00.000Z'); // 18:00
    expect(streakReminderAt(dayEnd, 'America/New_York').toISOString()).toBe('2026-11-16T02:00:00.000Z'); // 21:00
    expect(streakReminderAt(dayEnd, 'Pacific/Honolulu').toISOString()).toBe('2026-11-16T07:00:00.000Z'); // 21:00
    expect(streakReminderAt(dayEnd, 'Asia/Kolkata').toISOString()).toBe('2026-11-16T09:00:00.000Z'); // 14:30
  });

  it('go to players with a streak of 2+ days and nothing found today, once', async () => {
    const a = await withDevice('alex', 'en', 'Europe/Istanbul');
    const b = await withDevice('bob', 'en', 'America/New_York');
    const c = await withDevice('cara'); // only played yesterday
    const d = await withDevice('dan'); // already played today
    t.setNow('2026-11-13T18:00:00Z');
    await find(a);
    await find(b);
    await find(d);
    t.setNow('2026-11-14T18:00:00Z');
    for (const p of [a, b, c, d]) await find(p);
    t.setNow('2026-11-15T18:00:00Z');
    await find(d);

    t.setNow('2026-11-16T01:59:00Z');
    expect(await sendStreakReminders(t.ctx)).toBe(0);
    t.setNow('2026-11-16T02:00:00Z'); // 21:00 in New York
    expect(await sendStreakReminders(t.ctx)).toBe(1);
    t.setNow('2026-11-16T09:00:00Z'); // 12:00 in Istanbul, 3 hours before the reset
    expect(await sendStreakReminders(t.ctx)).toBe(1);
    expect(await sendStreakReminders(t.ctx)).toBe(0);

    expect((await sentTo('alex', '/')).map((m) => m.title)).toEqual(['Keep your 2-day streak 🔥']);
    expect(await sentTo('bob', '/')).toHaveLength(1);
    expect(await sentTo('cara', '/')).toHaveLength(0);
    expect(await sentTo('dan', '/')).toHaveLength(0);
  });
});

describe('monthly results', () => {
  it('tell each player with friends and points where they finished, once', async () => {
    const a = await withDevice('alex');
    const b = await withDevice('bob', 'de');
    const c = await withDevice('cara'); // a friend without points
    const d = await withDevice('dan'); // points but no friends
    await befriend(a, b);
    await befriend(a, c);
    await find(a, 2);
    await find(b, 0);
    await find(d, 0);

    // Sent an hour after the last wave (days starting 00:00 UTC the next day) starts December.
    t.setNow('2026-12-01T13:00:00Z'); // wave 12 has started December, the last wave hasn't
    expect(await sendMonthlyResults(t.ctx)).toBe(0);
    t.setNow('2026-12-02T00:30:00Z'); // too soon after the last wave's reset
    expect(await sendMonthlyResults(t.ctx)).toBe(0);
    t.setNow('2026-12-02T01:00:00Z');
    expect(await sendMonthlyResults(t.ctx)).toBe(2);
    t.setNow('2026-12-02T01:05:00Z');
    expect(await sendMonthlyResults(t.ctx)).toBe(0);

    expect((await sentTo('alex', '/leaderboard')).map((m) => m.body)).toEqual([
      'You finished #1 of 3 among your friends. Can you defend your crown?',
    ]);
    expect((await sentTo('bob', '/leaderboard')).map((m) => m.body)).toEqual([
      'Platz 2 von 2 unter deinen Freunden. Ein neuer Monat hat begonnen!',
    ]);
    expect(await sentTo('cara', '/leaderboard')).toHaveLength(0);
    expect(await sentTo('dan', '/leaderboard')).toHaveLength(0);
  });
});
