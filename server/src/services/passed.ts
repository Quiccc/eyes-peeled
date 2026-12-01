import { and, eq, ne } from 'drizzle-orm';

import type { Ctx } from '../context';
import { dailyWords, submissions, users } from '../db/schema';
import { todayGame } from '../lib/time';
import { monthTotals } from './leaderboard';
import { notifyLater } from './push';
import { blockedIds, friendIds } from './relationships';

/**
 * After a valid find: tell each friend this find moved the player ahead of on the friends board. Points
 * only (a tie isn't a pass), and at most one such push per pair per day.
 */
export async function notifyPassed(ctx: Ctx, passerId: string, submissionId: string): Promise<void> {
  const [[find], [passer], friends, blocked] = await Promise.all([
    ctx.db
      .select({ points: submissions.points, combo: submissions.comboPoints, status: submissions.status })
      .from(submissions)
      .where(eq(submissions.id, submissionId)),
    ctx.db.select({ username: users.username, bannedAt: users.bannedAt }).from(users).where(eq(users.id, passerId)),
    friendIds(ctx, passerId),
    blockedIds(ctx, passerId),
  ]);
  if (find?.status !== 'valid' || !passer?.username || passer.bannedAt) return;
  const others = friends.filter((id) => !blocked.has(id));
  if (!others.length) return;
  const totals = await monthTotals(ctx, [passerId, ...others]);
  const after = totals.get(passerId) ?? 0;
  const before = after - find.points - find.combo;
  const passed = others.filter((id) => {
    const theirs = totals.get(id) ?? 0;
    return theirs > 0 && before <= theirs && theirs < after;
  });
  notifyLater(ctx, passed, {
    kind: 'passed',
    key: `${passerId}:${todayGame(ctx.clock)}`,
    params: { name: `@${passer.username}` },
    url: '/leaderboard',
  });
}

/**
 * After a valid find: if it was the player's last open word of today (the premium word doesn't count, so
 * everyone can finish), tell their friends. Once per player per day.
 */
export async function notifyAllFound(ctx: Ctx, userId: string, date: string): Promise<void> {
  if (date !== todayGame(ctx.clock)) return;
  const [words, found, [player]] = await Promise.all([
    ctx.db
      .select({ id: dailyWords.id })
      .from(dailyWords)
      .where(and(eq(dailyWords.date, date), ne(dailyWords.difficulty, 'expert'))),
    ctx.db
      .select({ id: dailyWords.id })
      .from(submissions)
      .innerJoin(dailyWords, eq(dailyWords.id, submissions.dailyWordId))
      .where(
        and(
          eq(submissions.userId, userId),
          eq(submissions.status, 'valid'),
          eq(dailyWords.date, date),
          ne(dailyWords.difficulty, 'expert'),
        ),
      ),
    ctx.db.select({ username: users.username, bannedAt: users.bannedAt }).from(users).where(eq(users.id, userId)),
  ]);
  if (!words.length || found.length < words.length || !player?.username || player.bannedAt) return;
  const [friends, blocked] = await Promise.all([friendIds(ctx, userId), blockedIds(ctx, userId)]);
  notifyLater(
    ctx,
    friends.filter((id) => !blocked.has(id)),
    { kind: 'friend_done', key: `${userId}:${date}`, params: { name: `@${player.username}` }, url: `/user/${userId}` },
  );
}
