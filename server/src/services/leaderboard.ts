import { eq, inArray, or, sql } from 'drizzle-orm';

import type { Leaderboard, LeaderboardEntry, LeaderboardScope } from '@shared/types';

import type { Ctx } from '../context';
import { blocks, users, type UserRow } from '../db/schema';
import { toUser } from '../lib/present';
import { rowsOf } from '../lib/sql';
import { addMonths, dateStart, gameMonth } from '../lib/time';
import { resolveDay } from './player-day';
import { friendIds } from './relationships';

const PAGE_SIZE = 20;

type Ranked = { user_id: string; points: number; rank: number };

/**
 * The global board is the same for everyone except the players each viewer blocked or was blocked
 * by, so it is computed once and reused (security-report.md F23): every profile view and leaderboard
 * page used to rank every player of the month. A credited, removed or banned find drops the cache
 * (invalidateStandings); the time limit is a safety net for anything else.
 */
const STANDINGS_TTL_MS = 30_000;
type Standing = { user_id: string; points: number };
type StandingsCache = Map<string, { builtAt: number; rows: Standing[] }>;
const standingsCache = new WeakMap<Ctx['db'], StandingsCache>();

/** Forget the cached global standings; the next board or profile ranks again. */
export function invalidateStandings(ctx: Ctx): void {
  standingsCache.delete(ctx.db);
}

/**
 * A month's points count the finds of words of that month's game dates. Players in different time zones
 * change months at different moments (each at their own first reset), so a board is per month.
 */
const inMonth = (month: string) =>
  sql`d.date >= ${`${month}-01`}::date AND d.date < ${`${addMonths(month, 1)}-01`}::date`;

/** The month the player is in now. */
export const playerMonth = (user: Parameters<typeof resolveDay>[0], now: Date) => resolveDay(user, now).date.slice(0, 7);

/** A month's scored, visible players, best first (the global board before blocks are taken out). */
async function globalStandings(ctx: Ctx, month: string): Promise<Standing[]> {
  const cache = standingsCache.get(ctx.db) ?? new Map();
  standingsCache.set(ctx.db, cache);
  const cached = cache.get(month);
  if (cached && Date.now() - cached.builtAt < STANDINGS_TTL_MS) return cached.rows;

  const rows = rowsOf<{ user_id: string; points: number }>(
    await ctx.db.execute(sql`
      SELECT s.user_id, SUM(s.points + s.combo_points)::int AS points
      FROM submissions s
      JOIN daily_words d ON d.id = s.daily_word_id
      JOIN users u ON u.id = s.user_id
      WHERE s.status = 'valid'
        AND ${inMonth(month)}
        AND u.banned_at IS NULL AND u.username IS NOT NULL
      GROUP BY s.user_id
      ORDER BY points DESC, MAX(s.received_at) ASC, s.user_id
    `),
  ).map((r) => ({ user_id: r.user_id, points: Number(r.points) }));
  for (const [m, c] of cache) if (Date.now() - c.builtAt >= STANDINGS_TTL_MS) cache.delete(m);
  cache.set(month, { builtAt: Date.now(), rows });
  return rows;
}

/** The global board as `me` sees it: without players either side blocked, ranked 1..n. */
async function globalRanked(ctx: Ctx, me: UserRow): Promise<Ranked[]> {
  const blockRows = await ctx.db
    .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId })
    .from(blocks)
    .where(or(eq(blocks.blockerId, me.id), eq(blocks.blockedId, me.id)));
  const hidden = new Set(blockRows.map((b) => (b.blockerId === me.id ? b.blockedId : b.blockerId)));
  const rows = await globalStandings(ctx, playerMonth(me, ctx.clock.now()));
  const visible = hidden.size ? rows.filter((r) => !hidden.has(r.user_id)) : rows;
  return visible.map((r, i) => ({ ...r, rank: i + 1 }));
}

/**
 * The friends board. Points = this month's valid finds plus their combo bonuses. Ties go to whoever reached their total
 * first (earliest latest-find), then user id, so ranks are stable across pages. The global board orders the same way.
 */
function friendsRankedQuery(ctx: Ctx, me: UserRow, memberIds: string[]) {
  const month = playerMonth(me, ctx.clock.now());
  const members = sql.join(
    memberIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  return sql`
    WITH scores AS (
      SELECT s.user_id, SUM(s.points + s.combo_points)::int AS points, MAX(s.received_at) AS last_at
      FROM submissions s
      JOIN daily_words d ON d.id = s.daily_word_id
      WHERE s.status = 'valid' AND ${inMonth(month)}
      GROUP BY s.user_id
    ),
    pool AS (
      SELECT u.id AS user_id, COALESCE(sc.points, 0) AS points, sc.last_at
      FROM users u
      LEFT JOIN scores sc ON sc.user_id = u.id
      WHERE u.banned_at IS NULL
        AND u.username IS NOT NULL
        AND u.id IN (${members})
        AND NOT EXISTS (
          SELECT 1 FROM blocks b
          WHERE (b.blocker_id = ${me.id}::uuid AND b.blocked_id = u.id)
             OR (b.blocker_id = u.id AND b.blocked_id = ${me.id}::uuid)
        )
    )
    SELECT user_id, points, (ROW_NUMBER() OVER (ORDER BY points DESC, last_at ASC NULLS LAST, user_id))::int AS rank
    FROM pool
  `;
}

export async function getLeaderboard(
  ctx: Ctx,
  me: UserRow,
  scope: LeaderboardScope,
  /** Offset from the previous page's nextCursor (validated digits), or none for the first page. */
  cursor: string | undefined,
): Promise<Leaderboard> {
  const day = resolveDay(me, ctx.clock.now());
  const month = day.date.slice(0, 7);
  const offset = cursor ? Number(cursor) : 0;
  let page: Ranked[];
  let mine: Ranked | undefined;
  if (scope === 'global') {
    const all = await globalRanked(ctx, me);
    page = all.slice(offset, offset + PAGE_SIZE + 1);
    mine = all.find((r) => r.user_id === me.id);
  } else {
    // A friends board is small, so it is ranked fresh each time.
    const ranked = friendsRankedQuery(ctx, me, [me.id, ...(await friendIds(ctx, me.id))]);
    page = rowsOf<Ranked>(
      await ctx.db.execute(sql`SELECT * FROM (${ranked}) r ORDER BY rank LIMIT ${PAGE_SIZE + 1} OFFSET ${offset}`),
    );
    [mine] = rowsOf<Ranked>(await ctx.db.execute(sql`SELECT * FROM (${ranked}) r WHERE user_id = ${me.id}::uuid`));
  }

  const shown = page.slice(0, PAGE_SIZE);
  const ids = [...new Set([...shown.map((r) => r.user_id), ...(mine ? [me.id] : [])])];
  const people = ids.length ? await ctx.db.select().from(users).where(inArray(users.id, ids)) : [];
  const byId = new Map(people.map((u) => [u.id, u]));
  const entry = (r: Ranked): LeaderboardEntry | null => {
    const u = byId.get(r.user_id);
    return u ? { rank: Number(r.rank), user: toUser(u, ctx.storage), points: Number(r.points) } : null;
  };

  return {
    month,
    resetsAt: dateStart(`${addMonths(month, 1)}-01`, day.wave).toISOString(),
    entries: shown.map(entry).filter((e): e is LeaderboardEntry => e !== null),
    me: mine ? entry(mine) : null,
    nextCursor: page.length > PAGE_SIZE ? String(offset + PAGE_SIZE) : null,
  };
}

/**
 * `month`'s points (finds plus combo bonuses) of each of `userIds`; players without any are left out. The
 * month defaults to the current one of the default wave.
 */
export async function monthTotals(ctx: Ctx, userIds: string[], month = gameMonth(ctx.clock.now())): Promise<Map<string, number>> {
  if (!userIds.length) return new Map();
  const ids = sql.join(
    userIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const rows = rowsOf<{ user_id: string; points: number }>(
    await ctx.db.execute(sql`
      SELECT s.user_id, SUM(s.points + s.combo_points)::int AS points
      FROM submissions s
      JOIN daily_words d ON d.id = s.daily_word_id
      WHERE s.status = 'valid' AND s.user_id IN (${ids}) AND ${inMonth(month)}
      GROUP BY s.user_id
    `),
  );
  return new Map(rows.map((r) => [r.user_id, Number(r.points)]));
}

/** The user's own month points and global rank (rank null with 0 points). */
export async function monthStanding(ctx: Ctx, me: UserRow, userId: string) {
  const row = (await globalRanked(ctx, me)).find((r) => r.user_id === userId);
  return { monthPoints: row ? Number(row.points) : 0, monthRank: row ? Number(row.rank) : null };
}
