import { and, count, desc, eq, ilike, isNotNull, or, sql, type SQL } from 'drizzle-orm';

import type { Ctx } from '../context';
import { dailyWords, friendships, refreshTokens, reports, submissions, users, words, type UserRow } from '../db/schema';
import type { PlayerFilter } from '../domain/enums';
import type { AdminPlayerDetail, AdminPlayerRow } from '../dto/admin';
import { notFound } from '../lib/errors';
import { monthTotals } from './leaderboard';
import { resolveDay } from './player-day';
import { streakFrom } from './profile';

/**
 * The admin panel's Players page: find a player, and see their record in one place. The actions on it
 * (ban, remove a photo or picture, reset the username) live in services/moderation.ts and account.ts.
 * Search text only ever reaches the database as a bound parameter.
 */

/** Players per page. */
const PAGE = 50;
/** Photos shown on a player's page. */
const RECENT = 30;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The outer query's player id, inside a subquery. Drizzle writes `users.id` as a bare "id" when the query
 * reads one table, which the subquery would take for its own table's id.
 */
const uid = sql`${sql.identifier('users')}.${sql.identifier('id')}`;

/** Reports about the player, directly or about one of their photos. */
const reportsAbout = (status?: 'open') => sql`(
  SELECT count(*)::int FROM ${reports} r
  WHERE (r.user_id = ${uid} OR r.submission_id IN (SELECT s.id FROM ${submissions} s WHERE s.user_id = ${uid}))
  ${status ? sql`AND r.status = ${status}` : sql``}
)`;

const columns = {
  user: users,
  finds: sql<number>`(SELECT count(*)::int FROM ${submissions} s WHERE s.user_id = ${uid} AND s.status = 'valid')`.mapWith(Number),
  lastFindAt: sql<Date | null>`(SELECT max(s.received_at) FROM ${submissions} s WHERE s.user_id = ${uid} AND s.status = 'valid')`.mapWith(
    users.createdAt,
  ),
  openReports: sql<number>`${reportsAbout('open')}`.mapWith(Number),
};

type Row = { user: UserRow; finds: number; lastFindAt: Date | null; openReports: number };

function toRow(ctx: Ctx, r: Row): AdminPlayerRow {
  const u = r.user;
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    provider: u.provider,
    avatarUrl: u.avatarKey ? ctx.storage.signedUrl(u.avatarKey) : null,
    isPremium: u.isPremium,
    bannedAt: u.bannedAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    finds: r.finds,
    lastFindAt: r.lastFindAt?.toISOString() ?? null,
    openReports: r.openReports,
  };
}

/** `%` and `_` are wildcards in LIKE: a search for them means the characters themselves. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Players, newest first, 50 at a time (`offset`: how many are already shown). `q` is part of a username or
 * name, or a whole player id.
 */
export async function listPlayers(ctx: Ctx, opts: { q?: string; filter: PlayerFilter; offset: number }): Promise<AdminPlayerRow[]> {
  const q = opts.q?.trim();
  const where: (SQL | undefined)[] = [];
  if (q) {
    const like = `%${likeEscape(q.replace(/^@/, ''))}%`;
    where.push(UUID.test(q) ? eq(users.id, q.toLowerCase()) : or(ilike(users.username, like), ilike(users.displayName, like)));
  }
  if (opts.filter === 'banned') where.push(isNotNull(users.bannedAt));
  if (opts.filter === 'premium') where.push(eq(users.isPremium, true));
  if (opts.filter === 'reported') where.push(sql`${reportsAbout('open')} > 0`);

  const rows = await ctx.db
    .select(columns)
    .from(users)
    .where(and(...where))
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(PAGE)
    .offset(opts.offset);
  return rows.map((r) => toRow(ctx, r));
}

/** Everything the admin panel shows about one player. */
export async function playerDetail(ctx: Ctx, id: string): Promise<AdminPlayerDetail> {
  const [row] = await ctx.db.select(columns).from(users).where(eq(users.id, id));
  if (!row) throw notFound('User not found.');

  const [totals] = await ctx.db
    .select({ points: sql<number>`coalesce(sum(${submissions.points} + ${submissions.comboPoints}), 0)::int`.mapWith(Number) })
    .from(submissions)
    .where(and(eq(submissions.userId, id), eq(submissions.status, 'valid')));

  const days = await ctx.db
    .selectDistinct({ day: dailyWords.date })
    .from(submissions)
    .innerJoin(dailyWords, eq(dailyWords.id, submissions.dailyWordId))
    .where(and(eq(submissions.userId, id), eq(submissions.status, 'valid')))
    .orderBy(desc(dailyWords.date))
    .limit(400);

  const [seen] = await ctx.db
    .select({ at: sql<Date | null>`max(${refreshTokens.createdAt})`.mapWith(refreshTokens.createdAt) })
    .from(refreshTokens)
    .where(eq(refreshTokens.userId, id));

  const [friends] = await ctx.db
    .select({ n: count() })
    .from(friendships)
    .where(or(eq(friendships.userA, id), eq(friendships.userB, id)));

  const [against] = await ctx.db
    .select({
      open: sql<number>`count(*) FILTER (WHERE ${reports.status} = 'open')::int`.mapWith(Number),
      actioned: sql<number>`count(*) FILTER (WHERE ${reports.status} = 'actioned')::int`.mapWith(Number),
      dismissed: sql<number>`count(*) FILTER (WHERE ${reports.status} = 'dismissed')::int`.mapWith(Number),
    })
    .from(reports)
    .where(
      or(
        eq(reports.userId, id),
        sql`${reports.submissionId} IN (SELECT s.id FROM ${submissions} s WHERE s.user_id = ${id}::uuid)`,
      ),
    );

  const [filed] = await ctx.db.select({ n: count() }).from(reports).where(eq(reports.reporterId, id));

  const recent = await ctx.db
    .select({ sub: submissions, word: words.label, date: dailyWords.date })
    .from(submissions)
    .innerJoin(dailyWords, eq(dailyWords.id, submissions.dailyWordId))
    .innerJoin(words, eq(words.id, dailyWords.wordId))
    .where(eq(submissions.userId, id))
    .orderBy(desc(submissions.receivedAt))
    .limit(RECENT);

  return {
    ...toRow(ctx, row),
    usernameChangedAt: row.user.usernameChangedAt?.toISOString() ?? null,
    points: totals?.points ?? 0,
    monthPoints: (await monthTotals(ctx, [id])).get(id) ?? 0,
    streak: streakFrom(
      days.map((d) => d.day),
      resolveDay(row.user, ctx.clock.now()).date,
    ),
    lastSeenAt: seen?.at?.toISOString() ?? null,
    friends: friends?.n ?? 0,
    reportsAgainst: { open: against?.open ?? 0, actioned: against?.actioned ?? 0, dismissed: against?.dismissed ?? 0 },
    reportsFiled: filed?.n ?? 0,
    recentSubmissions: recent.map(({ sub, word, date }) => ({
      id: sub.id,
      word,
      date,
      status: sub.status,
      points: sub.status === 'valid' ? sub.points + sub.comboPoints : 0,
      imageUrl: sub.imageKey ? ctx.storage.signedUrl(sub.imageKey) : null,
      hiddenAt: sub.hiddenAt?.toISOString() ?? null,
      receivedAt: sub.receivedAt.toISOString(),
    })),
  };
}
