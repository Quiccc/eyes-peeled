import { and, desc, eq, inArray } from 'drizzle-orm';

import type { Ctx } from '../context';
import { dailyWords, submissions, users, type UserRow } from '../db/schema';
import { isWave, waveForZone } from '../domain/waves';
import { logger } from '../lib/logger';
import { addDays, dateStart, gameDate, nextDayStart } from '../lib/time';

/**
 * Each player's game day. A player plays in one release wave (domain/waves.ts), from the time zone the app
 * sends. When it changes, the new wave takes over from the player's next game day (users.pendingFrom):
 * nobody plays a date twice or reaches tomorrow's words early by changing their phone's time zone.
 */

export type PlayerDay = {
  wave: number;
  /** The game date the player is on. While `waiting`, the date they're waiting for. */
  date: string;
  /** When `date` started (or starts, while waiting) for the player. */
  start: Date;
  nextResetAt: Date;
  /**
   * Moved to a wave that hasn't reached the player's next date yet: no words until `nextResetAt`.
   */
  waiting: boolean;
};

type WaveState = Pick<UserRow, 'wave' | 'pendingWave' | 'pendingFrom'>;

/** Where `user` stands at `now`. Pure; `switched` says the pending wave has taken over (save it). */
export function resolveDay(user: WaveState, now: Date): PlayerDay & { switched: boolean } {
  const day = (wave: number) => ({
    wave,
    date: gameDate(now, wave),
    start: dateStart(gameDate(now, wave), wave),
    nextResetAt: nextDayStart(now, wave),
    waiting: false,
  });
  const current = day(user.wave);
  if (user.pendingWave === null || !user.pendingFrom || current.date < user.pendingFrom) {
    return { ...current, switched: false };
  }
  const next = day(user.pendingWave);
  if (next.date >= user.pendingFrom) return { ...next, switched: true };
  const start = dateStart(user.pendingFrom, user.pendingWave);
  return { wave: user.pendingWave, date: user.pendingFrom, start, nextResetAt: start, waiting: true, switched: false };
}

/** The player's game day now, saving a wave change that has taken effect. */
export async function playerDay(ctx: Ctx, user: UserRow): Promise<PlayerDay> {
  const { switched, ...day } = resolveDay(user, ctx.clock.now());
  if (switched) {
    await ctx.db
      .update(users)
      .set({ wave: day.wave, pendingWave: null, pendingFrom: null })
      .where(and(eq(users.id, user.id), eq(users.pendingWave, day.wave)));
    Object.assign(user, { wave: day.wave, pendingWave: null, pendingFrom: null });
  }
  return day;
}

/** The last game date the player sent a photo for, or null. */
async function lastPlayed(ctx: Ctx, userId: string): Promise<string | null> {
  const [row] = await ctx.db
    .select({ date: dailyWords.date })
    .from(submissions)
    .innerJoin(dailyWords, eq(dailyWords.id, submissions.dailyWordId))
    .where(eq(submissions.userId, userId))
    .orderBy(desc(dailyWords.date))
    .limit(1);
  return row?.date ?? null;
}

/**
 * The app's time zone (X-Time-Zone). A new wave is queued to start on the date after the last one the player
 * sent a photo for; until the player reaches that date in their current wave, they stay in it. Moving back
 * before then cancels the change. Unknown zones are ignored.
 */
export async function noteTimeZone(ctx: Ctx, user: UserRow, timeZone: string | undefined): Promise<void> {
  if (!timeZone || timeZone.length > 64) return;
  const now = ctx.clock.now();
  const wave = waveForZone(timeZone, now);
  if (wave === null || !isWave(wave)) return;
  const target = user.pendingWave ?? user.wave;
  if (wave === target && timeZone === user.timeZone) return;

  let set: Partial<UserRow> = { timeZone };
  if (wave === user.wave) {
    set = { ...set, pendingWave: null, pendingFrom: null };
  } else if (wave !== target) {
    const last = await lastPlayed(ctx, user.id);
    // A change already waiting keeps its date: the player hasn't played since.
    const from = user.pendingFrom ?? (last ? addDays(last, 1) : '1970-01-01');
    set = { ...set, pendingWave: wave, pendingFrom: from };
    logger.info({ userId: user.id, from: user.wave, to: wave, pendingFrom: from }, 'wave change queued');
  }
  await ctx.db.update(users).set(set).where(eq(users.id, user.id));
  Object.assign(user, set);
}

/** The current game date of each of `userIds` (for "today" feeds), without saving anything. */
export async function currentDates(ctx: Ctx, userIds: string[]): Promise<Map<string, string>> {
  if (!userIds.length) return new Map();
  const now = ctx.clock.now();
  const rows = await ctx.db
    .select({ id: users.id, wave: users.wave, pendingWave: users.pendingWave, pendingFrom: users.pendingFrom })
    .from(users)
    .where(inArray(users.id, userIds));
  return new Map(rows.map((r) => [r.id, resolveDay(r, now).date]));
}
