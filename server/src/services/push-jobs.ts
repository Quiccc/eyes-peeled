import { lt, sql } from 'drizzle-orm';

import { pruneRefreshTokens, pruneUsedNonces } from '../auth/tokens';
import { pruneAttestChallenges } from './attestation';
import { pruneAdminSessions } from '../middleware/admin';
import type { Ctx } from '../context';
import { jobRuns } from '../db/schema';
import { rowsOf } from '../lib/sql';
import { WAVES } from '../domain/waves';
import { addDays, addMonths, dayStart, gameDate, gameMonth, monthStart, nextDayStart } from '../lib/time';
import { streakFrom } from './profile';
import { checkReceipts, notify, prunePushLog, sendDailyPush, type Push } from './push';

/** Pushes sent by the once-a-minute job rather than by something a player did. */

const HOUR_MS = 3_600_000;

/** Send `push` with per-player params, one notify() per distinct text. */
async function notifyEach(ctx: Ctx, recipients: { id: string; push: Push }[]): Promise<void> {
  const groups = new Map<string, { ids: string[]; push: Push }>();
  for (const r of recipients) {
    const key = JSON.stringify([r.push.kind, r.push.key, r.push.params]);
    const group = groups.get(key) ?? { ids: [], push: r.push };
    group.ids.push(r.id);
    groups.set(key, group);
  }
  for (const g of groups.values()) await notify(ctx, g.ids, g.push);
}

// ---- streak at risk -------------------------------------------------------------

/** Remind this long before the reset... */
const STREAK_LEAD_MS = 3 * HOUR_MS;
/** ...unless that is night where the player is (local hours outside [QUIET_END, QUIET_START)): then at QUIET_START before. */
const QUIET_START = 21;
const QUIET_END = 8;
/** The earliest a reminder can be due, measured from the start of the game day (see streakReminderAt). */
const STREAK_EARLIEST_MS = 24 * HOUR_MS - STREAK_LEAD_MS - (24 - QUIET_START + QUIET_END) * HOUR_MS;

/** Local hour and minute of `at` in `timeZone` (UTC if unknown). */
function localClock(at: Date, timeZone: string | null): { hour: number; minute: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone ?? 'UTC',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(at);
  } catch {
    return { hour: at.getUTCHours(), minute: at.getUTCMinutes() };
  }
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { hour: part('hour') % 24, minute: part('minute') };
}

/**
 * When to remind a player in `timeZone` that the game day ending at `dayEnd` is about to take their streak:
 * 3 hours before the reset, or 21:00 their time before that if it would land at night.
 */
export function streakReminderAt(dayEnd: Date, timeZone: string | null): Date {
  const target = new Date(dayEnd.getTime() - STREAK_LEAD_MS);
  const { hour, minute } = localClock(target, timeZone);
  if (hour >= QUIET_END && hour < QUIET_START) return target;
  const sinceQuietStart = ((hour - QUIET_START + 24) % 24) * 60 + minute;
  return new Date(target.getTime() - sinceQuietStart * 60_000);
}

/**
 * "Keep your N-day streak": to players with a streak of 2+ days who have found (or sent) nothing today,
 * once per game day, at their streakReminderAt. Returns how many players it went to.
 */
export async function sendStreakReminders(ctx: Ctx): Promise<number> {
  const now = ctx.clock.now();
  // Each wave's today and yesterday, for the waves far enough into their day for a reminder to be due.
  const days = WAVES.filter((w) => now.getTime() - dayStart(now, w).getTime() >= STREAK_EARLIEST_MS).map((w) => {
    const today = gameDate(now, w);
    return sql`(${w}::smallint, ${today}::date, ${addDays(today, -1)}::date)`;
  });
  if (!days.length) return 0;

  // In the wave (no change waiting), found something yesterday, nothing valid or pending today, has a
  // device, wants it, not reminded yet.
  const candidates = rowsOf<{ id: string; wave: number; today: string; time_zone: string | null }>(
    await ctx.db.execute(sql`
      SELECT u.id, u.wave, w.today::text AS today,
        (SELECT t.time_zone FROM push_tokens t WHERE t.user_id = u.id ORDER BY t.updated_at DESC LIMIT 1) AS time_zone
      FROM users u
      JOIN (VALUES ${sql.join(days, sql`, `)}) AS w(wave, today, yesterday) ON w.wave = u.wave
      LEFT JOIN notification_prefs p ON p.user_id = u.id
      WHERE u.banned_at IS NULL AND u.username IS NOT NULL AND u.pending_wave IS NULL
        AND (p.user_id IS NULL OR p.streak)
        AND EXISTS (SELECT 1 FROM push_tokens t WHERE t.user_id = u.id)
        AND EXISTS (
          SELECT 1 FROM submissions s JOIN daily_words d ON d.id = s.daily_word_id
          WHERE s.user_id = u.id AND s.status = 'valid' AND d.date = w.yesterday
        )
        AND NOT EXISTS (
          SELECT 1 FROM submissions s JOIN daily_words d ON d.id = s.daily_word_id
          WHERE s.user_id = u.id AND s.status IN ('valid', 'pending') AND d.date = w.today
        )
        AND NOT EXISTS (SELECT 1 FROM push_log l WHERE l.recipient_id = u.id AND l.kind = 'streak' AND l.key = w.today::text)
    `),
  );
  const due = candidates.filter((c) => streakReminderAt(nextDayStart(now, Number(c.wave)), c.time_zone) <= now);
  if (!due.length) return 0;

  const ids = sql.join(
    due.map((c) => sql`${c.id}::uuid`),
    sql`, `,
  );
  const found = rowsOf<{ user_id: string; date: string }>(
    await ctx.db.execute(sql`
      SELECT DISTINCT s.user_id, d.date::text AS date
      FROM submissions s JOIN daily_words d ON d.id = s.daily_word_id
      WHERE s.status = 'valid' AND s.user_id IN (${ids}) AND d.date >= ${addDays(gameDate(now), -400)}
    `),
  );
  const byUser = new Map<string, string[]>();
  for (const d of found) byUser.set(d.user_id, [...(byUser.get(d.user_id) ?? []), d.date]);

  const reminders = due
    .map((c) => ({ id: c.id, today: c.today, streak: streakFrom(byUser.get(c.id) ?? [], c.today) }))
    .filter((r) => r.streak >= 2);
  await notifyEach(
    ctx,
    reminders.map((r) => ({ id: r.id, push: { kind: 'streak', key: r.today, params: { days: String(r.streak) }, url: '/' } })),
  );
  return reminders.length;
}

// ---- monthly results ------------------------------------------------------------

/**
 * Sent this long after the month's first reset in the last wave (every player has finished the month by
 * then), so it doesn't arrive together with that wave's "new words".
 */
const MONTHLY_DELAY_MS = HOUR_MS;
/** A server that was down longer than this after MONTHLY_DELAY_MS skips the month. */
const MONTHLY_WINDOW_MS = 3 * HOUR_MS;

/**
 * "You finished #2 of 7 among your friends": once per month, to each player who scored last month and has
 * friends, ranked like the friends board (points, then whoever got there first). Returns how many players.
 */
export async function sendMonthlyResults(ctx: Ctx): Promise<number> {
  const now = ctx.clock.now();
  const lastWave = WAVES[WAVES.length - 1]!;
  const since = now.getTime() - monthStart(now, lastWave).getTime() - MONTHLY_DELAY_MS;
  if (since < 0 || since > MONTHLY_WINDOW_MS) return 0;
  const month = addMonths(gameMonth(now, lastWave), -1);

  const claimed = await ctx.db
    .insert(jobRuns)
    .values({ name: 'monthly_push', lastKey: month })
    .onConflictDoUpdate({ target: jobRuns.name, set: { lastKey: month }, setWhere: lt(jobRuns.lastKey, month) })
    .returning();
  if (!claimed.length) return 0;

  const [scores, friendships, blocks] = await Promise.all([
    ctx.db.execute(sql`
      SELECT s.user_id, SUM(s.points + s.combo_points)::int AS points, MAX(s.received_at) AS last_at
      FROM submissions s
      JOIN daily_words d ON d.id = s.daily_word_id
      WHERE s.status = 'valid'
        AND d.date >= ${`${month}-01`}::date
        AND d.date < ${`${addMonths(month, 1)}-01`}::date
      GROUP BY s.user_id
    `),
    // Every eligible friendship: the whole graph is small next to a month of finds.
    ctx.db.execute(sql`
      SELECT f.user_a, f.user_b FROM friendships f
      JOIN users a ON a.id = f.user_a JOIN users b ON b.id = f.user_b
      WHERE a.banned_at IS NULL AND a.username IS NOT NULL AND b.banned_at IS NULL AND b.username IS NOT NULL
    `),
    ctx.db.execute(sql`SELECT blocker_id, blocked_id FROM blocks`),
  ]);

  const score = new Map(
    rowsOf<{ user_id: string; points: number; last_at: string | Date }>(scores).map((r) => [
      r.user_id,
      { points: Number(r.points), lastAt: new Date(r.last_at).getTime() },
    ]),
  );
  const blocked = new Set(
    rowsOf<{ blocker_id: string; blocked_id: string }>(blocks).flatMap((b) => [
      `${b.blocker_id}:${b.blocked_id}`,
      `${b.blocked_id}:${b.blocker_id}`,
    ]),
  );
  const friends = new Map<string, string[]>();
  for (const f of rowsOf<{ user_a: string; user_b: string }>(friendships)) {
    if (blocked.has(`${f.user_a}:${f.user_b}`)) continue;
    friends.set(f.user_a, [...(friends.get(f.user_a) ?? []), f.user_b]);
    friends.set(f.user_b, [...(friends.get(f.user_b) ?? []), f.user_a]);
  }

  // Same order as the friends board: points, then the earlier last find, then id.
  const order = (a: string, b: string) => {
    const sa = score.get(a);
    const sb = score.get(b);
    const byPoints = (sb?.points ?? 0) - (sa?.points ?? 0);
    if (byPoints) return byPoints;
    const byTime = (sa?.lastAt ?? Infinity) - (sb?.lastAt ?? Infinity);
    if (byTime) return byTime;
    return a < b ? -1 : 1;
  };

  const results: { id: string; push: Push }[] = [];
  for (const [id, s] of score) {
    const mine = friends.get(id);
    if (!mine?.length || s.points <= 0) continue;
    const board = [id, ...mine].sort(order);
    const rank = board.indexOf(id) + 1;
    const total = String(board.length);
    results.push({
      id,
      push:
        rank === 1
          ? { kind: 'monthly_won', key: month, params: { total }, url: '/leaderboard' }
          : { kind: 'monthly', key: month, params: { rank: String(rank), total }, url: '/leaderboard' },
    });
  }
  // notify() leaves out banned players and anyone who switched the leaderboard pushes off.
  await notifyEach(ctx, results);
  return results.length;
}

// ---- the job --------------------------------------------------------------------

/** Run every minute: the daily push, streak reminders, monthly results, receipt checks and cleanup. */
let running = false;

export async function runPushJobs(ctx: Ctx): Promise<void> {
  // A slow run (a big daily push) must not overlap the next minute's.
  if (running) return;
  running = true;
  try {
    await sendDailyPush(ctx);
    await sendStreakReminders(ctx);
    await sendMonthlyResults(ctx);
    await checkReceipts(ctx);
    await prunePushLog(ctx);
    await pruneRefreshTokens(ctx);
    await pruneUsedNonces(ctx);
    await pruneAttestChallenges(ctx);
    await pruneAdminSessions(ctx);
  } finally {
    running = false;
  }
}
