import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { dailyWords, monthGroups, words } from '../src/db/schema';
import { slotFor } from '../src/domain/waves';
import { SUPPORTED_LOCALES } from '../src/i18n/locale';
import { seedTranslations } from '../src/seed/word-translations';
import { WORD_POOL } from '../src/seed/words';
import { wordsForDate } from '../src/services/daily-words';
import { INDOOR_WORDS, replaceWords } from '../src/services/replace-words';
import { fillMonth } from '../src/services/schedule';
import { startTestServer, type TestServer } from './helpers';

const labels = Object.values(WORD_POOL).flat();

describe('the word pool', () => {
  it('has three months of words per difficulty and no word twice', () => {
    for (const pool of Object.values(WORD_POOL)) expect(pool).toHaveLength(92);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('never gives two words the same name in a language', () => {
    for (const locale of SUPPORTED_LOCALES.filter((l) => l !== 'en')) {
      const seen = new Map<string, string>();
      for (const label of labels) {
        const name = seedTranslations(label)[locale]!.toLocaleLowerCase(locale);
        expect(seen.get(name), `${locale} "${name}" is also ${label}`).toBeUndefined();
        seen.set(name, label);
      }
    }
  });
});

describe('replaceWords', () => {
  let t: TestServer;
  const months = ['2027-01', '2027-02', '2027-03'];
  const opts = { months, reviewerWeek: true, overwriteTranslations: false, dryRun: false };
  const groups = () =>
    t.ctx.db
      .select({ month: monthGroups.month, slot: monthGroups.slot, difficulty: monthGroups.difficulty, label: words.label })
      .from(monthGroups)
      .innerJoin(words, eq(words.id, monthGroups.wordId));

  beforeEach(async () => {
    t = await startTestServer();
    t.setNow('2026-12-30T18:00:00Z');
    await t.ctx.db.insert(words).values([
      { label: 'toaster', difficulty: 'easy' },
      { label: 'umbrella', difficulty: 'medium' },
    ]);
    await fillMonth(t.ctx, '2026-12');
    await fillMonth(t.ctx, '2027-01');
    await wordsForDate(t.ctx, '2026-12-30', 12);
  });
  afterEach(() => t.close());

  it('retires other words and plans the months without repeats, leaving played days alone', async () => {
    const december = (await groups()).filter((g) => g.month === '2026-12');
    const played = await t.ctx.db.select().from(dailyWords);
    expect(played).toHaveLength(4);

    const r = await replaceWords(t.ctx, opts);
    expect(r.retired).toEqual(['toaster', 'umbrella']);
    expect(r.planned).toBe(90 * 4);

    const all = await groups();
    expect(all.filter((g) => g.month === '2026-12')).toEqual(december);
    expect(await t.ctx.db.select().from(dailyWords)).toEqual(played);
    for (const [difficulty, pool] of Object.entries(WORD_POOL)) {
      const used = all.filter((g) => months.includes(g.month) && g.difficulty === difficulty).map((g) => g.label);
      expect(used).toHaveLength(90);
      expect(new Set(used).size).toBe(90);
      expect(used.every((l) => (pool as readonly string[]).includes(l))).toBe(true);
    }
    for (const wave of [12, 20]) {
      for (let day = 1; day <= 7; day++) {
        const slot = slotFor(`2027-01-0${day}`, wave);
        expect(INDOOR_WORDS).toContain(all.find((g) => g.month === '2027-01' && g.slot === slot && g.difficulty === 'easy')!.label);
      }
    }
  });

  it('changes nothing on a dry run, or once a region has started the month', async () => {
    const before = await groups();
    expect((await replaceWords(t.ctx, { ...opts, dryRun: true })).planned).toBe(90 * 4);
    expect(await groups()).toEqual(before);
    t.setNow('2026-12-31T22:30:00Z');
    await expect(replaceWords(t.ctx, opts)).rejects.toThrow(/already been played/);
    expect(await groups()).toEqual(before);
    expect((await t.ctx.db.select().from(words).where(eq(words.label, 'toaster')))[0]!.enabled).toBe(true);
  });

  it('reports stored translations that differ, and overwrites them only when asked', async () => {
    const spanish = async () => (await t.ctx.db.select().from(words).where(eq(words.label, 'chair')))[0]!.translations.es;
    await t.ctx.db.update(words).set({ translations: { ...seedTranslations('chair'), es: 'silla de oficina' } }).where(eq(words.label, 'chair'));
    const r = await replaceWords(t.ctx, opts);
    expect(r.translationDiffs).toEqual([{ label: 'chair', locale: 'es', stored: 'silla de oficina', seed: 'silla' }]);
    expect(await spanish()).toBe('silla de oficina');
    await replaceWords(t.ctx, { ...opts, overwriteTranslations: true });
    expect(await spanish()).toBe('silla');
  });
});
