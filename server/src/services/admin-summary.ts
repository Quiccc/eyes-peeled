import { and, eq, gte, isNotNull, lte, min, sql } from 'drizzle-orm';

import type { Ctx } from '../context';
import { bugReports, dailyWords, reports, submissions, users, words } from '../db/schema';
import { difficulties } from '../domain/enums';
import type { AdminSummary } from '../dto/admin';
import { addDays, todayGame } from '../lib/time';

/** Days ahead (today included) whose schedule the dashboard checks. */
const SCHEDULE_DAYS = 14;
const DAY_MS = 86_400_000;

/** Everything the admin panel's dashboard shows, from count queries. */
export async function adminSummary(ctx: Ctx): Promise<AdminSummary> {
  const today = todayGame(ctx.clock);

  // The queue groups a photo's reports together, and a player's reports that name no photo.
  const groupKey = sql`coalesce(${reports.submissionId}::text, 'u:' || ${reports.userId}::text, 'deleted')`;
  const [open] = await ctx.db
    .select({
      groups: sql<number>`count(distinct ${groupKey})::int`.mapWith(Number),
      oldest: min(reports.createdAt),
    })
    .from(reports)
    .where(eq(reports.status, 'open'));

  const [bugs] = await ctx.db
    .select({ n: sql<number>`count(*)::int`.mapWith(Number) })
    .from(bugReports)
    .where(eq(bugReports.status, 'open'));

  const todays = await ctx.db
    .select({ difficulty: dailyWords.difficulty, label: words.label })
    .from(dailyWords)
    .innerJoin(words, eq(words.id, dailyWords.wordId))
    .where(eq(dailyWords.date, today));
  const todayWords = Object.fromEntries(
    difficulties.map((d) => [d, todays.find((w) => w.difficulty === d)?.label ?? null]),
  ) as AdminSummary['today']['words'];

  const [planned] = await ctx.db
    .select({ n: sql<number>`count(*)::int`.mapWith(Number) })
    .from(dailyWords)
    .where(and(gte(dailyWords.date, today), lte(dailyWords.date, addDays(today, SCHEDULE_DAYS - 1))));

  // Like the Stats page: a removed photo was a find before moderation.
  const isFind = sql`${submissions.status} in ('valid', 'removed')`;
  const [week] = await ctx.db
    .select({
      attempts: sql<number>`count(*)::int`.mapWith(Number),
      finds: sql<number>`(count(*) filter (where ${isFind}))::int`.mapWith(Number),
      invalid: sql<number>`(count(*) filter (where ${submissions.status} = 'invalid'))::int`.mapWith(Number),
      finders: sql<number>`(count(distinct ${submissions.userId}) filter (where ${isFind}))::int`.mapWith(Number),
    })
    .from(submissions)
    .innerJoin(dailyWords, eq(dailyWords.id, submissions.dailyWordId))
    .where(and(gte(dailyWords.date, addDays(today, -6)), lte(dailyWords.date, today)));

  const weekAgo = new Date(ctx.clock.now().getTime() - 7 * DAY_MS);
  const [people] = await ctx.db
    .select({
      total: sql<number>`count(*)::int`.mapWith(Number),
      newLast7: sql<number>`(count(*) filter (where ${users.createdAt} >= ${weekAgo.toISOString()}::timestamptz))::int`.mapWith(Number),
      banned: sql<number>`(count(*) filter (where ${isNotNull(users.bannedAt)}))::int`.mapWith(Number),
      premium: sql<number>`(count(*) filter (where ${users.isPremium}))::int`.mapWith(Number),
    })
    .from(users);

  const finds = week?.finds ?? 0;
  const decided = finds + (week?.invalid ?? 0);
  return {
    openReports: open?.groups ?? 0,
    oldestOpenReportAt: open?.oldest?.toISOString() ?? null,
    openBugs: bugs?.n ?? 0,
    today: { date: today, words: todayWords },
    emptySlots: Math.max(0, SCHEDULE_DAYS * difficulties.length - (planned?.n ?? 0)),
    last7: {
      attempts: week?.attempts ?? 0,
      finds,
      passRate: decided ? Math.round((finds / decided) * 1000) / 1000 : null,
      finders: week?.finders ?? 0,
    },
    players: { total: people?.total ?? 0, newLast7: people?.newLast7 ?? 0, banned: people?.banned ?? 0, premium: people?.premium ?? 0 },
  };
}
