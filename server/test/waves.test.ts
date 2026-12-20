import { afterEach, describe, expect, it } from 'vitest';

import type { Daily, UserProfile } from '@shared/types';

import { playDate, slotFor, WAVE_REGIONS, WAVES, waveForZone } from '../src/domain/waves';
import { addDays, daysInMonth } from '../src/lib/time';
import { MAX_POINTS } from '../src/services/scoring';
import { resolveDay } from '../src/services/player-day';
import { sendDailyPush } from '../src/services/push';
import { jpeg, startTestServer, type TestServer } from './helpers';

/** Local hour (with minutes as a fraction) at which `wave`'s game day starts, in `timeZone`, on `date`. */
function localRelease(timeZone: string, date: string, wave: number): number {
  const at = new Date(Date.parse(`${date}T00:00:00Z`) + wave * 3_600_000);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return part('hour') + part('minute') / 60;
}

describe('release waves', () => {
  it('names every wave, with places that really are in it', () => {
    expect(WAVE_REGIONS.map((r) => r.wave)).toEqual(WAVES);
    const examples: Record<number, string[]> = {
      [-2]: ['Pacific/Tongatapu', 'Pacific/Apia', 'Pacific/Kiritimati'],
      0: ['Pacific/Auckland', 'Pacific/Fiji'],
      2: ['Asia/Tokyo', 'Asia/Seoul', 'Australia/Sydney'],
      4: ['Asia/Shanghai', 'Asia/Bangkok', 'Australia/Perth'],
      6: ['Asia/Kolkata', 'Asia/Karachi', 'Asia/Dhaka'],
      8: ['Europe/Istanbul', 'Asia/Dubai', 'Europe/Moscow', 'Africa/Nairobi'],
      10: ['Europe/Berlin', 'Africa/Johannesburg', 'Africa/Cairo'],
      12: ['Europe/London', 'Europe/Lisbon', 'Africa/Dakar'],
      14: ['America/Sao_Paulo', 'America/Argentina/Buenos_Aires'],
      16: ['America/New_York', 'America/Bogota', 'America/Puerto_Rico'],
      18: ['America/Chicago', 'America/Denver', 'America/Mexico_City'],
      20: ['America/Los_Angeles', 'America/Anchorage'],
      22: ['Pacific/Honolulu'],
      24: ['Etc/GMT+12'],
    };
    for (const r of WAVE_REGIONS) {
      for (const zone of examples[r.wave]!) expect([zone, waveForZone(zone, new Date('2026-06-01T00:00:00Z'))]).toEqual([zone, r.wave]);
    }
  });

  const zones = [
    'Asia/Tokyo',
    'Europe/Istanbul',
    'Europe/London',
    'Europe/Berlin',
    'America/New_York',
    'America/Los_Angeles',
    'America/Sao_Paulo',
    'Australia/Sydney',
    'Asia/Kolkata',
    'Asia/Kathmandu',
    'Pacific/Kiritimati',
    'Pacific/Pago_Pago',
    'UTC',
  ];

  it('brings the words around local noon, summer and winter', () => {
    for (const zone of zones) {
      for (const date of ['2026-01-15', '2026-07-15']) {
        const wave = waveForZone(zone, new Date(`${date}T00:00:00Z`))!;
        expect(WAVES).toContain(wave);
        const local = localRelease(zone, date, wave);
        expect(local, `${zone} ${date}`).toBeGreaterThanOrEqual(11);
        expect(local, `${zone} ${date}`).toBeLessThan(14);
      }
    }
  });

  it("doesn't move anyone to another wave when the clocks change", () => {
    for (const zone of zones) {
      expect(waveForZone(zone, new Date('2026-01-15T00:00:00Z'))).toBe(waveForZone(zone, new Date('2026-07-15T00:00:00Z')));
    }
    expect(waveForZone('Not/AZone', new Date())).toBeNull();
  });

  it('plays every group once a month in each wave, never the same one in two waves on a day', () => {
    for (const month of ['2026-02', '2028-02', '2026-04', '2026-05']) {
      const days = daysInMonth(month);
      for (const wave of WAVES) {
        const slots = new Set<number>();
        for (let d = 0; d < days; d++) slots.add(slotFor(addDays(`${month}-01`, d), wave));
        expect(slots.size).toBe(days);
        for (let slot = 1; slot <= days; slot++) expect(slotFor(playDate(month, slot, wave), wave)).toBe(slot);
      }
      for (let d = 0; d < days; d++) {
        const date = addDays(`${month}-01`, d);
        expect(new Set(WAVES.map((w) => slotFor(date, w))).size).toBe(WAVES.length);
      }
      // A group reaches the next time zone over a week or more later.
      for (let i = 1; i < WAVES.length; i++) {
        const apart = Math.abs(slotFor(`${month}-01`, WAVES[i]!) - slotFor(`${month}-01`, WAVES[i - 1]!));
        expect(Math.min(apart, days - apart)).toBeGreaterThanOrEqual(7);
      }
    }
  });
});

describe('resolveDay', () => {
  const user = { wave: 12, pendingWave: null, pendingFrom: null };

  it('moving east: the new wave takes over when the old day ends, mid-way through its own day', () => {
    const moving = { ...user, pendingWave: 2, pendingFrom: '2026-11-15' };
    expect(resolveDay(moving, new Date('2026-11-15T06:00:00Z'))).toMatchObject({ wave: 12, date: '2026-11-14' });
    const after = resolveDay(moving, new Date('2026-11-15T12:00:01Z'));
    expect(after).toMatchObject({ wave: 2, date: '2026-11-15', waiting: false, switched: true });
    expect(after.nextResetAt.toISOString()).toBe('2026-11-16T02:00:00.000Z');
  });

  it('moving west: no words until the new wave reaches the next date', () => {
    const moving = { ...user, pendingWave: 16, pendingFrom: '2026-11-15' };
    const gap = resolveDay(moving, new Date('2026-11-15T13:00:00Z'));
    expect(gap).toMatchObject({ wave: 16, date: '2026-11-15', waiting: true, switched: false });
    expect(gap.nextResetAt.toISOString()).toBe('2026-11-15T16:00:00.000Z');
    expect(resolveDay(moving, new Date('2026-11-15T16:00:01Z'))).toMatchObject({ wave: 16, date: '2026-11-15', switched: true });
  });
});

describe('players in different time zones', () => {
  let t: TestServer;
  afterEach(() => t.close());
  const tz = (auth: Record<string, string>, zone: string) => ({ ...auth, 'X-Time-Zone': zone });
  const daily = async (auth: Record<string, string>) => (await t.http().get('/daily').set(auth)).body as Daily;
  const upload = (auth: Record<string, string>, wordId: string) =>
    t.http().post(`/words/${wordId}/submissions`).set(auth).attach('photo', jpeg(), 'p.jpg');

  it('get different words, each at their own noon, with points from their own start', async () => {
    t = await startTestServer();
    t.setNow('2026-11-15T03:00:00Z'); // 12:00 in Tokyo, 03:00 in London
    const k = await t.signIn('kenji');
    const l = await t.signIn('lucy');
    const tokyo = await daily(tz(k.auth, 'Asia/Tokyo'));
    const london = await daily(tz(l.auth, 'Europe/London'));
    expect(tokyo.date).toBe('2026-11-15');
    expect(tokyo.nextResetAt).toBe('2026-11-16T02:00:00.000Z');
    expect(london.date).toBe('2026-11-14');
    expect(london.nextResetAt).toBe('2026-11-15T12:00:00.000Z');
    expect(tokyo.words.map((w) => w.id)).not.toEqual(expect.arrayContaining(london.words.map((w) => w.id)));

    // An hour into Tokyo's day: 23/24 of the points.
    const easy = tokyo.words.find((w) => w.difficulty === 'easy')!;
    const res = await upload(tz(k.auth, 'Asia/Tokyo'), easy.id);
    expect(res.body.status).toBe('valid');
    expect(res.body.points).toBe(Math.round((MAX_POINTS.easy * 23) / 24));
    // Someone else's words can't be played.
    expect((await upload(tz(l.auth, 'Europe/London'), easy.id)).status).toBe(404);
  });

  it('a new player starts in their own wave right away', async () => {
    t = await startTestServer();
    const n = await t.signIn('nora');
    const d = await daily(tz(n.auth, 'America/New_York'));
    expect(d.nextResetAt).toBe('2026-11-15T16:00:00.000Z');
  });

  it('moving east keeps the day until it ends, then joins the new wave, and keeps the streak', async () => {
    t = await startTestServer();
    const a = await t.signIn('alex');
    const london = tz(a.auth, 'Europe/London');
    const today = await daily(london);
    expect((await upload(london, today.words[0]!.id)).body.status).toBe('valid');

    // Flies to Tokyo: today's words stay until today ends at 12:00 UTC.
    const tokyo = tz(a.auth, 'Asia/Tokyo');
    expect((await daily(tokyo)).words.map((w) => w.id)).toEqual(today.words.map((w) => w.id));
    t.setNow('2026-11-15T03:00:00Z');
    expect((await daily(tokyo)).date).toBe('2026-11-14');

    t.setNow('2026-11-15T12:00:01Z');
    const next = await daily(tokyo);
    expect(next.date).toBe('2026-11-15');
    expect(next.nextResetAt).toBe('2026-11-16T02:00:00.000Z');
    expect((await upload(tokyo, next.words[0]!.id)).body.status).toBe('valid');
    expect(((await t.http().get(`/users/${a.id}`).set(tokyo)).body as UserProfile).streak).toBe(2);
  });

  it('moving west waits for the new wave instead of playing a date twice', async () => {
    t = await startTestServer();
    const a = await t.signIn('alex');
    const london = tz(a.auth, 'Europe/London');
    const today = await daily(london);
    expect((await upload(london, today.words[0]!.id)).body.status).toBe('valid');

    const newYork = tz(a.auth, 'America/New_York');
    t.setNow('2026-11-15T13:00:00Z'); // New York is still on the 14th, which alex has played
    const gap = await daily(newYork);
    expect(gap.words).toEqual([]);
    expect(gap.nextResetAt).toBe('2026-11-15T16:00:00.000Z');
    expect((await upload(newYork, today.words[1]!.id)).status).toBe(404);

    t.setNow('2026-11-15T16:00:01Z');
    const next = await daily(newYork);
    expect(next.date).toBe('2026-11-15');
    expect(next.words.length).toBeGreaterThan(0);
  });

  it('changing the zone back cancels the move', async () => {
    t = await startTestServer();
    const a = await t.signIn('alex');
    const today = await daily(tz(a.auth, 'Europe/London'));
    await upload(tz(a.auth, 'Europe/London'), today.words[0]!.id);
    await daily(tz(a.auth, 'America/New_York'));
    await daily(tz(a.auth, 'Europe/Dublin'));
    t.setNow('2026-11-15T13:00:00Z');
    expect((await daily(tz(a.auth, 'Europe/Dublin'))).date).toBe('2026-11-15');
  });

  it('sends "new words" to each wave when its day starts', async () => {
    t = await startTestServer();
    const k = await t.signIn('kenji');
    const l = await t.signIn('lucy');
    const device = async (p: typeof k, zone: string, name: string) => {
      await daily(tz(p.auth, zone));
      await t.http().put('/me/push-token').set(tz(p.auth, zone)).send({ token: `ExponentPushToken[${name}]`, platform: 'ios' });
    };
    await device(k, 'Asia/Tokyo', 'kenji');
    await device(l, 'Europe/London', 'lucy');

    t.setNow('2026-11-15T02:00:30Z');
    expect(await sendDailyPush(t.ctx)).toBe(1);
    expect(await sendDailyPush(t.ctx)).toBe(0);
    t.setNow('2026-11-15T12:00:30Z');
    expect(await sendDailyPush(t.ctx)).toBe(1);
    expect((await t.pushes()).map((m) => m.to)).toEqual(['ExponentPushToken[kenji]', 'ExponentPushToken[lucy]']);
  });
});
