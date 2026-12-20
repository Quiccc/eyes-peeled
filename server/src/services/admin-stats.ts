import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';

import type { Ctx } from '../context';
import { dailyWords, submissions, words } from '../db/schema';
import { byDifficulty } from '../domain/enums';
import { slotFor, WAVE_REGIONS, waveInfo } from '../domain/waves';
import type { WordDayStats } from '../dto/admin';
import { badRequest } from '../lib/errors';
import { addDays, todayGame } from '../lib/time';

const MAX_RANGE_DAYS = 120;

const REGIONS = new Map(WAVE_REGIONS.map((r) => [r.wave, waveInfo(r)]));

/** Per daily word (one per wave and difficulty a day) in [from, to] (validated YYYY-MM-DD). Defaults to the last 30 days. Removed photos count as valid finds. */
export async function wordStats(ctx: Ctx, range: { from?: string; to?: string }): Promise<WordDayStats[]> {
  const to = range.to ?? todayGame(ctx.clock);
  const from = range.from ?? addDays(to, -29);
  if (from > to) throw badRequest('"from" must be on or before "to".');
  if (addDays(from, MAX_RANGE_DAYS) < to) throw badRequest(`Pick at most ${MAX_RANGE_DAYS} days.`);

  const isValid = sql`${submissions.status} in ('valid', 'removed')`;
  const rows = await ctx.db
    .select({
      date: dailyWords.date,
      wave: dailyWords.wave,
      difficulty: dailyWords.difficulty,
      wordId: words.id,
      label: words.label,
      attempts: sql<number>`count(${submissions.id})::int`,
      valid: sql<number>`(count(${submissions.id}) filter (where ${isValid}))::int`,
      invalid: sql<number>`(count(${submissions.id}) filter (where ${submissions.status} = 'invalid'))::int`,
      finders: sql<number>`(count(distinct ${submissions.userId}) filter (where ${isValid}))::int`,
      avgInvalidConfidence: sql<number | null>`(avg(${submissions.confidence}) filter (where ${submissions.status} = 'invalid'))::real`,
    })
    .from(dailyWords)
    .innerJoin(words, eq(words.id, dailyWords.wordId))
    .leftJoin(submissions, eq(submissions.dailyWordId, dailyWords.id))
    .where(and(gte(dailyWords.date, from), lte(dailyWords.date, to)))
    .groupBy(dailyWords.id, dailyWords.date, dailyWords.wave, dailyWords.difficulty, words.id, words.label)
    .orderBy(asc(dailyWords.date));

  rows.sort((a, b) => a.date.localeCompare(b.date) || a.wave - b.wave || byDifficulty(a, b));
  return rows.map((r) => {
    const decided = r.valid + r.invalid;
    // A wave outside WAVE_REGIONS can't be stored (isWave guards it); the fallback only keeps the type honest.
    const region = REGIONS.get(r.wave) ?? { wave: r.wave, utc: '', places: `Wave ${r.wave}`, startsUtc: '' };
    return {
      ...r,
      ...region,
      slot: slotFor(r.date, r.wave),
      passRate: decided ? Math.round((r.valid / decided) * 1000) / 1000 : null,
      avgInvalidConfidence: r.avgInvalidConfidence == null ? null : Math.round(r.avgInvalidConfidence * 1000) / 1000,
    };
  });
}
