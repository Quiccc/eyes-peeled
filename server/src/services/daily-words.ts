import { and, eq, inArray } from 'drizzle-orm';

import type { Difficulty } from '@shared/types';

import type { Ctx } from '../context';
import { dailyWords, monthGroups, words, type WordRow, type WordTranslations } from '../db/schema';
import { byDifficulty, difficulties } from '../domain/enums';
import { playDate, slotFor, WAVES } from '../domain/waves';
import { addMonths, daysBetween } from '../lib/time';

type TodayWord = {
  dailyWordId: string;
  wordId: string;
  label: string;
  translations: WordTranslations;
  difficulty: Difficulty;
};

const NO_REPEAT_DAYS = 14;

/**
 * A random enabled word of `difficulty` for slot `slot` of `month`. Every wave plays the month's slots in its
 * own order, so a word's distance to its other uses (this month's groups and the months either side) is
 * measured in the wave where they come closest. Words used within 14 days that way are avoided. When the pool
 * is too small for that, it picks among the words whose nearest use is furthest away, so repeats are spread
 * as widely as the pool allows. Null if the pool is empty.
 */
export async function pickWord(ctx: Ctx, month: string, slot: number, difficulty: Difficulty): Promise<WordRow | null> {
  const pool = await ctx.db
    .select()
    .from(words)
    .where(and(eq(words.difficulty, difficulty), eq(words.enabled, true)));
  if (!pool.length) return null;

  const used = await ctx.db
    .select({ wordId: monthGroups.wordId, month: monthGroups.month, slot: monthGroups.slot })
    .from(monthGroups)
    .where(
      and(
        eq(monthGroups.difficulty, difficulty),
        inArray(monthGroups.month, [addMonths(month, -1), month, addMonths(month, 1)]),
      ),
    );
  const here = WAVES.map((w) => playDate(month, slot, w));
  const gap = new Map<string, number>();
  for (const u of used) {
    if (u.month === month && u.slot === slot) continue;
    const days = Math.min(...WAVES.map((w, i) => Math.abs(daysBetween(here[i]!, playDate(u.month, u.slot, w)))));
    gap.set(u.wordId, Math.min(gap.get(u.wordId) ?? Infinity, days));
  }
  const gapOf = (w: WordRow) => gap.get(w.id) ?? Infinity;

  const fresh = pool.filter((w) => gapOf(w) > NO_REPEAT_DAYS);
  const widest = Math.max(...pool.map(gapOf));
  const choices = fresh.length ? fresh : pool.filter((w) => gapOf(w) === widest);
  return choices[Math.floor(Math.random() * choices.length)] ?? null;
}

/**
 * The group of slot `slot` of `month`, one word id per difficulty. Empty places are picked now and saved
 * (ON CONFLICT DO NOTHING keeps concurrent first requests safe), so every wave gets the same group.
 */
export async function groupOf(ctx: Ctx, month: string, slot: number): Promise<Map<Difficulty, string>> {
  const load = async () =>
    new Map(
      (
        await ctx.db
          .select({ difficulty: monthGroups.difficulty, wordId: monthGroups.wordId })
          .from(monthGroups)
          .where(and(eq(monthGroups.month, month), eq(monthGroups.slot, slot)))
      ).map((r) => [r.difficulty, r.wordId]),
    );
  const group = await load();
  if (group.size === difficulties.length) return group;
  for (const difficulty of difficulties) {
    if (group.has(difficulty)) continue;
    const pick = await pickWord(ctx, month, slot, difficulty);
    if (!pick) throw new Error(`No enabled words for difficulty "${difficulty}"`);
    await ctx.db.insert(monthGroups).values({ month, slot, difficulty, wordId: pick.id }).onConflictDoNothing();
  }
  return load();
}

/**
 * The words `wave` plays on `date`, easy -> expert. Made from the month's group for the wave's slot the first
 * time the wave reaches the date; after that the day's rows stay as they are.
 */
export async function wordsForDate(ctx: Ctx, date: string, wave: number): Promise<TodayWord[]> {
  let rows = await loadDay(ctx, date, wave);
  if (rows.length < difficulties.length) {
    const group = await groupOf(ctx, date.slice(0, 7), slotFor(date, wave));
    const have = new Set(rows.map((r) => r.difficulty));
    for (const difficulty of difficulties) {
      if (have.has(difficulty)) continue;
      await ctx.db
        .insert(dailyWords)
        .values({ date, wave, difficulty, wordId: group.get(difficulty)! })
        .onConflictDoNothing();
    }
    rows = await loadDay(ctx, date, wave);
  }
  return rows.sort(byDifficulty);
}

function loadDay(ctx: Ctx, date: string, wave: number): Promise<TodayWord[]> {
  return ctx.db
    .select({
      dailyWordId: dailyWords.id,
      wordId: words.id,
      label: words.label,
      translations: words.translations,
      difficulty: dailyWords.difficulty,
    })
    .from(dailyWords)
    .innerJoin(words, eq(words.id, dailyWords.wordId))
    .where(and(eq(dailyWords.date, date), eq(dailyWords.wave, wave)));
}

type WordInfo = { label: string; translations: WordTranslations; difficulty: Difficulty; date: string };

/** Label, translations + difficulty for a set of daily word ids (for feeds and profiles). */
export async function dailyWordInfo(ctx: Ctx, dailyWordIds: string[]) {
  if (!dailyWordIds.length) return new Map<string, WordInfo>();
  const rows = await ctx.db
    .select({
      id: dailyWords.id,
      label: words.label,
      translations: words.translations,
      difficulty: dailyWords.difficulty,
      date: dailyWords.date,
    })
    .from(dailyWords)
    .innerJoin(words, eq(words.id, dailyWords.wordId))
    .where(inArray(dailyWords.id, dailyWordIds));
  return new Map(rows.map((r) => [r.id, r]));
}

export async function dailyWordById(ctx: Ctx, dailyWordId: string) {
  const [row] = await ctx.db
    .select({
      id: dailyWords.id,
      date: dailyWords.date,
      wave: dailyWords.wave,
      difficulty: dailyWords.difficulty,
      label: words.label,
      translations: words.translations,
      minConfidence: words.minConfidence,
    })
    .from(dailyWords)
    .innerJoin(words, eq(words.id, dailyWords.wordId))
    .where(eq(dailyWords.id, dailyWordId));
  return row ?? null;
}
