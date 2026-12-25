import { and, eq, inArray } from 'drizzle-orm';

import type { Difficulty } from '@shared/types';

import type { Ctx } from '../context';
import { monthGroups, words } from '../db/schema';
import { slotFor } from '../domain/waves';
import type { WordTranslations } from '../dto/admin';
import { seedTranslations } from '../seed/word-translations';
import { WORD_POOL } from '../seed/words';
import { fillMonth, getSchedule } from './schedule';

/** Easy words that can be found indoors, for App Store reviewers who play from a desk. */
export const INDOOR_WORDS = [
  'chair', 'cup', 'book', 'key', 'table', 'door', 'window', 'umbrella', 'backpack', 'spoon', 'lamp', 'bottle', 'blanket', 'shoe',
] as const satisfies readonly (typeof WORD_POOL)['easy'][number][];

/** Where Apple reviews from: US Pacific, and Ireland/UK. */
const REVIEWER_WAVES = [20, 12];

export type ReplaceOptions = {
  /** YYYY-MM, consecutive. No wave may have started the first one. */
  months: string[];
  /** Plan INDOOR_WORDS for the first 7 days of the first month in the reviewers' waves. */
  reviewerWeek: boolean;
  /** Overwrite stored translations that differ from the seed's (e.g. edited in the admin panel). */
  overwriteTranslations: boolean;
  /** Do everything, then roll it back. */
  dryRun: boolean;
};

export type ReplaceResult = {
  retired: string[];
  enabled: number;
  /** Places planned again. */
  planned: number;
  translationDiffs: { label: string; locale: string; stored: string; seed: string }[];
};

class Rollback extends Error {}

/**
 * Make WORD_POOL the only enabled words and plan `months` again from them. Everything already played, and every
 * other month, stays as it is. All or nothing.
 */
export async function replaceWords(ctx: Pick<Ctx, 'db' | 'clock'>, opts: ReplaceOptions): Promise<ReplaceResult> {
  let result: ReplaceResult | undefined;
  try {
    await ctx.db.transaction(async (db) => {
      const tx = { db, clock: ctx.clock };
      for (const month of opts.months) {
        const locked = (await getSchedule(tx, month)).slots.filter((s) => s.locked).length;
        if (locked) throw new Error(`${locked} groups of ${month} have already been played. Nothing was changed.`);
      }

      const rows = await db.select().from(words);
      const keyOf = (w: { label: string; difficulty: Difficulty }) => `${w.difficulty}:${w.label}`;
      const pool = new Set(
        Object.entries(WORD_POOL).flatMap(([d, labels]) => labels.map((label) => keyOf({ label, difficulty: d as Difficulty }))),
      );
      const kept = rows.filter((w) => pool.has(keyOf(w)));
      if (kept.length !== pool.size) {
        throw new Error(`${pool.size - kept.length} pool words are missing. Start the server once with the new pool first.`);
      }

      const retire = rows.filter((w) => w.enabled && !pool.has(keyOf(w)));
      if (retire.length) await db.update(words).set({ enabled: false }).where(inArray(words.id, retire.map((w) => w.id)));
      await db.update(words).set({ enabled: true }).where(inArray(words.id, kept.map((w) => w.id)));

      const translationDiffs: ReplaceResult['translationDiffs'] = [];
      for (const w of kept) {
        const seed = seedTranslations(w.label);
        const diffs = (Object.keys(seed) as (keyof WordTranslations)[]).filter((l) => w.translations[l] !== seed[l]);
        for (const l of diffs) translationDiffs.push({ label: w.label, locale: l, stored: w.translations[l] ?? '', seed: seed[l]! });
        if (diffs.length && opts.overwriteTranslations) {
          await db.update(words).set({ translations: { ...w.translations, ...seed } }).where(eq(words.id, w.id));
        }
      }

      await db.delete(monthGroups).where(inArray(monthGroups.month, opts.months));
      let planned = 0;
      const [first] = opts.months;
      if (opts.reviewerWeek && first) {
        const slots = new Set(
          REVIEWER_WAVES.flatMap((wave) => Array.from({ length: 7 }, (_, i) => slotFor(`${first}-0${i + 1}`, wave))),
        );
        const indoor = await db
          .select({ id: words.id })
          .from(words)
          .where(and(eq(words.difficulty, 'easy'), inArray(words.label, [...INDOOR_WORDS])));
        const groups = [...slots].map((slot, i) => ({ month: first, slot, difficulty: 'easy' as const, wordId: indoor[i]!.id }));
        await db.insert(monthGroups).values(groups);
        planned += groups.length;
      }
      for (const month of opts.months) planned += (await fillMonth(tx, month)).filled;

      result = { retired: retire.map((w) => w.label).sort(), enabled: kept.length, planned, translationDiffs };
      if (opts.dryRun) throw new Rollback();
    });
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
  }
  return result!;
}
