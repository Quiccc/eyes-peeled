import { and, eq, gte, inArray, isNotNull, lte, min, sql } from 'drizzle-orm';

import type { Ctx } from '../context';
import { bugReports, dailyWords, monthGroups, reports, submissions, users, words } from '../db/schema';
import { difficulties } from '../domain/enums';
import { slotFor, WAVE_REGIONS, waveInfo, WAVES } from '../domain/waves';
import type { AdminSummary } from '../dto/admin';
import { addDays, gameDate, todayGame } from '../lib/time';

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

  // The groups some wave plays in the next SCHEDULE_DAYS days.
  const now = ctx.clock.now();
  const needed = new Set<string>();
  for (const wave of WAVES) {
    const first = gameDate(now, wave);
    for (let i = 0; i < SCHEDULE_DAYS; i++) {
      const date = addDays(first, i);
      needed.add(`${date.slice(0, 7)}:${slotFor(date, wave)}`);
    }
  }
  const months = [...new Set([...needed].map((k) => k.slice(0, 7)))];
  const groups = await ctx.db
    .select({ month: monthGroups.month, slot: monthGroups.slot, difficulty: monthGroups.difficulty, label: words.label })
    .from(monthGroups)
    .innerJoin(words, eq(words.id, monthGroups.wordId))
    .where(inArray(monthGroups.month, months));
  const planned = groups.filter((g) => needed.has(`${g.month}:${g.slot}`)).length;
  const todayWaves: AdminSummary['today']['waves'] = WAVE_REGIONS.map((r) => {
    const date = gameDate(now, r.wave);
    const slot = slotFor(date, r.wave);
    const words = Object.fromEntries(
      difficulties.map((d) => [
        d,
        groups.find((g) => g.month === date.slice(0, 7) && g.slot === slot && g.difficulty === d)?.label ?? null,
      ]),
    ) as AdminSummary['today']['waves'][number]['words'];
    return { ...waveInfo(r), date, slot, words };
  });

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
    today: { waves: todayWaves },
    emptySlots: Math.max(0, needed.size * difficulties.length - planned),
    last7: {
      attempts: week?.attempts ?? 0,
      finds,
      passRate: decided ? Math.round((finds / decided) * 1000) / 1000 : null,
      finders: week?.finders ?? 0,
    },
    players: { total: people?.total ?? 0, newLast7: people?.newLast7 ?? 0, banned: people?.banned ?? 0, premium: people?.premium ?? 0 },
  };
}
