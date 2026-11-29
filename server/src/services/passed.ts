import { eq } from 'drizzle-orm';

import type { Ctx } from '../context';
import { submissions, users } from '../db/schema';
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
    ctx.db.select({ username: users.username }).from(users).where(eq(users.id, passerId)),
    friendIds(ctx, passerId),
    blockedIds(ctx, passerId),
  ]);
  if (find?.status !== 'valid' || !passer?.username) return;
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
