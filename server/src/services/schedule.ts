import { eq } from 'drizzle-orm';

import type { Difficulty } from '@shared/types';

import type { Ctx } from '../context';
import { monthGroups, words } from '../db/schema';
import { difficulties } from '../domain/enums';
import { playDate, WAVE_REGIONS, waveInfo, WAVES } from '../domain/waves';
import type { MonthSchedule, ScheduleSlot } from '../dto/admin';
import { badRequest, notFound } from '../lib/errors';
import { daysInMonth, gameDate, gameMonth, nextMonthStart } from '../lib/time';
import { pickWord } from './daily-words';

/**
 * The month's word groups, planned a month at a time in the admin panel (Schedule page). A group (slot) is
 * locked once any wave has reached the day it plays it: players may already have seen it.
 */

/** Has any wave reached the day it plays `slot` of `month`? */
function isLocked(month: string, slot: number, now: Date): boolean {
  return WAVES.some((w) => playDate(month, slot, w) <= gameDate(now, w));
}

export async function getSchedule(ctx: Pick<Ctx, 'db' | 'clock'>, month: string): Promise<MonthSchedule> {
  const now = ctx.clock.now();
  const rows = await ctx.db
    .select({ slot: monthGroups.slot, difficulty: monthGroups.difficulty, wordId: words.id, label: words.label })
    .from(monthGroups)
    .innerJoin(words, eq(words.id, monthGroups.wordId))
    .where(eq(monthGroups.month, month));

  const slots: ScheduleSlot[] = Array.from({ length: daysInMonth(month) }, (_, i) => {
    const slot = i + 1;
    const plays = WAVE_REGIONS.map((r) => {
      const date = playDate(month, slot, r.wave);
      return { ...waveInfo(r), date, now: date === gameDate(now, r.wave) };
    });
    const dates = plays.map((p) => p.date).sort();
    return {
      slot,
      words: { easy: null, medium: null, hard: null, expert: null },
      firstPlay: dates[0]!,
      lastPlay: dates[dates.length - 1]!,
      plays,
      playingNow: plays.filter((p) => p.now).length,
      locked: isLocked(month, slot, now),
    };
  });
  for (const r of rows) slots[r.slot - 1]!.words[r.difficulty] = { wordId: r.wordId, label: r.label };
  return { month, slots };
}

/**
 * Fill every empty place of `month`'s groups. Never changes a planned one. Picks only enabled words,
 * spreading repeats (see pickWord). Returns how many places were filled.
 */
export async function fillMonth(ctx: Pick<Ctx, 'db' | 'clock'>, month: string): Promise<{ filled: number; schedule: MonthSchedule }> {
  const before = await getSchedule(ctx, month);
  let filled = 0;
  for (const s of before.slots) {
    for (const difficulty of difficulties) {
      if (s.words[difficulty]) continue;
      const pick = await pickWord(ctx, month, s.slot, difficulty);
      if (!pick) throw badRequest(`No enabled ${difficulty} words. Add or enable some first.`);
      const inserted = await ctx.db
        .insert(monthGroups)
        .values({ month, slot: s.slot, difficulty, wordId: pick.id })
        .onConflictDoNothing()
        .returning({ slot: monthGroups.slot });
      filled += inserted.length;
    }
  }
  return { filled, schedule: await getSchedule(ctx, month) };
}

/** Change one word of a group that no wave has played yet. */
export async function setSlot(ctx: Ctx, month: string, slot: number, difficulty: Difficulty, wordId: string): Promise<void> {
  if (slot < 1 || slot > daysInMonth(month)) throw badRequest(`${month} has no group ${slot}.`);
  if (isLocked(month, slot, ctx.clock.now())) throw badRequest('Players have already had this group. It can\'t be changed.');
  const [word] = await ctx.db.select().from(words).where(eq(words.id, wordId));
  if (!word) throw notFound('Word not found.');
  if (word.difficulty !== difficulty) throw badRequest(`"${word.label}" is a ${word.difficulty} word, not ${difficulty}.`);
  if (!word.enabled) throw badRequest(`"${word.label}" is retired. Enable it first.`);

  await ctx.db
    .insert(monthGroups)
    .values({ month, slot, difficulty, wordId })
    .onConflictDoUpdate({ target: [monthGroups.month, monthGroups.slot, monthGroups.difficulty], set: { wordId } });
}

/**
 * AUTO_SCHEDULE: during the 1st-7th of each month, fill next month's empty places. Returns the number
 * filled. Safe to call often: planned places are never changed.
 */
export async function autoSchedule(ctx: Ctx): Promise<number> {
  const now = ctx.clock.now();
  if (Number(gameDate(now).slice(8)) > 7) return 0;
  return (await fillMonth(ctx, gameMonth(nextMonthStart(now)))).filled;
}
