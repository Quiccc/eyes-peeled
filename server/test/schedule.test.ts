import { afterEach, describe, expect, it } from 'vitest';

import type { Daily, Difficulty } from '@shared/types';

import { playDate, slotFor, WAVES } from '../src/domain/waves';
import { addDays, gameDate } from '../src/lib/time';
import { WORD_POOL } from '../src/seed/words';
import type { AdminWord, MonthSchedule } from '../src/dto/admin';
import { jpeg, startTestServer, type TestServer } from './helpers';

const ADMIN = { Authorization: 'Bearer test-admin-token' };

let t: TestServer;
const start = async () => {
  t = await startTestServer({ ADMIN_TOKEN: 'test-admin-token' });
  return t;
};
afterEach(() => t.close());

const schedule = async (month = '2026-11') =>
  (await t.http().get(`/admin/schedule?month=${month}`).set(ADMIN)).body as MonthSchedule;
const fill = (month = '2026-11') => t.http().post('/admin/schedule').set(ADMIN).send({ month });
const words = async () => (await t.http().get('/admin/words').set(ADMIN)).body as AdminWord[];
const wordId = async (label: string, difficulty: Difficulty) =>
  (await words()).find((w) => w.label === label && w.difficulty === difficulty)!.id;
const setSlot = (month: string, slot: number, difficulty: Difficulty, id: string) =>
  t.http().put(`/admin/schedule/${month}/${slot}/${difficulty}`).set(ADMIN).send({ wordId: id });

describe('admin auth', () => {
  it('hides admin routes without the token', async () => {
    await start();
    expect((await t.http().get('/admin/check')).status).toBe(404);
    expect((await t.http().get('/admin/check').set({ Authorization: 'Bearer nope' })).status).toBe(404);
    expect((await t.http().get('/admin/check').set(ADMIN)).status).toBe(204);
  });
});

describe('monthly schedule', () => {
  it("fills every empty place of the month's groups and keeps planned ones", async () => {
    await start();
    const cup = await wordId('cup', 'easy');
    expect((await setSlot('2026-12', 20, 'easy', cup)).status).toBe(204);

    const res = await fill('2026-12');
    expect(res.status).toBe(200);
    expect(res.body.filled).toBe(31 * 4 - 1);

    const month = await schedule('2026-12');
    expect(month.slots).toHaveLength(31);
    for (const slot of month.slots) expect(Object.values(slot.words).filter(Boolean)).toHaveLength(4);
    expect(month.slots[19]!.words.easy!.label).toBe('cup');
    // Days starting 12:00 UTC play group N on day N; other regions on other days.
    const plays = month.slots[19]!.plays;
    expect(plays.map((p) => p.wave)).toEqual(WAVES);
    expect(plays.find((p) => p.wave === 12)!.date).toBe('2026-12-20');
    expect(new Set(plays.map((p) => p.date)).size).toBe(WAVES.length);
    expect(month.slots[19]!.firstPlay).toBe(plays.map((p) => p.date).sort()[0]);
    expect(month.slots[19]!.lastPlay).toBe(plays.map((p) => p.date).sort().at(-1));
    // December hasn't started anywhere yet (the clock is in mid-November).
    expect(month.slots.every((g) => g.playingNow === 0)).toBe(true);
    // In November every wave is playing one group today, and it is locked.
    const nov = await schedule('2026-11');
    expect(nov.slots.reduce((n, g) => n + g.playingNow, 0)).toBe(WAVES.length);
    for (const g of nov.slots) {
      expect(g.playingNow).toBe(g.plays.filter((p) => p.now).length);
      if (g.playingNow) expect(g.locked).toBe(true);
    }

    // Filling again changes nothing.
    expect((await fill('2026-12')).body.filled).toBe(0);
  });

  it('serves the planned group to each wave on its own day', async () => {
    await start();
    const vase = await wordId('vase', 'medium');
    expect((await setSlot('2026-12', 15, 'medium', vase)).status).toBe(204);

    t.setNow('2026-12-15T20:00:00Z');
    const a = await t.signIn('alex'); // no time zone yet: days start 12:00 UTC
    expect(((await t.http().get('/daily').set(a.auth)).body as Daily).words.find((w) => w.difficulty === 'medium')!.word).toBe(
      'vase',
    );

    // Tokyo (days start 02:00 UTC) gets group 15 on another day.
    const tokyoDay = playDate('2026-12', 15, 2);
    expect(tokyoDay).not.toBe('2026-12-15');
    t.setNow(`${tokyoDay}T03:00:00Z`);
    const k = await t.signIn('kenji');
    const daily = (await t.http().get('/daily').set({ ...k.auth, 'X-Time-Zone': 'Asia/Tokyo' })).body as Daily;
    expect(daily.date).toBe(tokyoDay);
    expect(daily.words.find((w) => w.difficulty === 'medium')!.word).toBe('vase');
  });

  it('spreads repeats as far apart as the pool allows, in every wave', async () => {
    await start();
    await fill('2026-11');
    await fill('2026-12');
    const groups = new Map<string, MonthSchedule['slots'][number]>();
    for (const month of ['2026-11', '2026-12']) for (const s of (await schedule(month)).slots) groups.set(`${month}:${s.slot}`, s);
    for (const wave of WAVES) {
      // The words this wave plays, day after day, through both months.
      const days: string[] = [];
      for (let d = '2026-11-01'; d < '2027-01-01'; d = addDays(d, 1)) days.push(d);
      for (const difficulty of ['easy', 'medium', 'hard', 'expert'] as const) {
        const last = new Map<string, number>();
        days.forEach((d, i) => {
          const label = groups.get(`${d.slice(0, 7)}:${slotFor(d, wave)}`)!.words[difficulty]!.label;
          if (last.has(label)) expect(i - last.get(label)!).toBeGreaterThanOrEqual(WORD_POOL[difficulty].length / 2);
          last.set(label, i);
        });
      }
    }
  });

  it('skips retired words', async () => {
    await start();
    const chair = await wordId('chair', 'easy');
    expect((await t.http().patch(`/admin/words/${chair}`).set(ADMIN).send({ enabled: false })).status).toBe(204);
    await fill('2026-12');
    const month = await schedule('2026-12');
    expect(month.slots.some((s) => s.words.easy?.label === 'chair')).toBe(false);
    expect((await setSlot('2026-12', 28, 'easy', chair)).status).toBe(400);
  });

  it("locks a group once any wave has had it, and a word's difficulty must match", async () => {
    await start();
    const cup = await wordId('cup', 'easy');
    const november = await schedule('2026-11');
    // Today (the 14th) in days starting 12:00 UTC: locked.
    expect(november.slots[13]!.locked).toBe(true);
    expect((await setSlot('2026-11', 14, 'easy', cup)).status).toBe(400);
    // Group 20 plays on the 20th at 12:00 UTC, but earlier in other regions.
    const now = new Date('2026-11-14T18:00:00Z');
    const reached = WAVES.some((w) => playDate('2026-11', 20, w) <= gameDate(now, w));
    expect(reached).toBe(true);
    expect(november.slots[19]!.locked).toBe(true);
    expect((await setSlot('2026-11', 20, 'easy', cup)).status).toBe(400);
    // Nobody has reached December yet.
    expect((await schedule('2026-12')).slots.every((s) => !s.locked)).toBe(true);
    expect((await setSlot('2026-12', 20, 'hard', cup)).status).toBe(400);
    expect((await setSlot('2026-12', 32, 'easy', cup)).status).toBe(400);
    expect((await setSlot('2027-02', 29, 'easy', cup)).status).toBe(400);
    expect((await t.http().get('/admin/schedule?month=2026-13').set(ADMIN)).status).toBe(400);
  });

  it('lists when a word was last played and when some wave plays it next', async () => {
    await start();
    const cup = await wordId('cup', 'easy');
    await setSlot('2026-12', 20, 'easy', cup);
    const firstPlay = (await schedule('2026-12')).slots[19]!.firstPlay;
    expect((await words()).find((w) => w.id === cup)!.nextUse).toBe(firstPlay);
  });
});

describe('adding words', () => {
  it('accepts any new word, stored trimmed and lower case, and schedules it', async () => {
    await start();
    const add = (label: string) => t.http().post('/admin/words').set(ADMIN).send({ label, difficulty: 'hard' });
    expect((await add(' Unicorn Mug ')).status).toBe(204);
    expect((await add('unicorn mug')).status).toBe(409);

    const mug = await wordId('unicorn mug', 'hard');
    expect((await setSlot('2026-12', 25, 'hard', mug)).status).toBe(204);
    expect((await schedule('2026-12')).slots[24]!.words.hard?.label).toBe('unicorn mug');
  });
});

describe('per-word threshold', () => {
  it('uses the word threshold instead of VERIFY_MIN_CONFIDENCE', async () => {
    await start();
    const a = await t.signIn('alex');
    const daily = (await t.http().get('/daily').set(a.auth)).body as Daily;
    const [easy, medium] = daily.words;
    t.setVerdict({ detected: true, confidence: 0.8 });

    const easyWord = await wordId(easy!.word, 'easy');
    await t.http().patch(`/admin/words/${easyWord}`).set(ADMIN).send({ minConfidence: 0.9 });

    const strict = await t.http().post(`/words/${easy!.id}/submissions`).set(a.auth).attach('photo', jpeg(), 'p.jpg');
    expect(strict.body.status).toBe('invalid');
    const normal = await t.http().post(`/words/${medium!.id}/submissions`).set(a.auth).attach('photo', jpeg(), 'p.jpg');
    expect(normal.body.status).toBe('valid');

    // Back to the default
    await t.http().patch(`/admin/words/${easyWord}`).set(ADMIN).send({ minConfidence: null });
    const again = await t.http().post(`/words/${easy!.id}/submissions`).set(a.auth).attach('photo', jpeg(), 'p.jpg');
    expect(again.body.status).toBe('valid');
  });
});
