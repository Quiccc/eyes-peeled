import { and, eq, gte, inArray, isNull, lt, or } from 'drizzle-orm';

import type { FeedItem } from '@shared/types';

import type { Ctx } from '../context';
import { submissions, users, type SubmissionRow, type UserRow } from '../db/schema';
import { toFeedItem } from '../lib/present';
import { dayStart, nextDayStart } from '../lib/time';
import { dailyWordInfo } from './daily-words';
import { reactionsFor } from './reactions';
import { blockedIds, friendIds } from './relationships';

/** Friends' finds today. */

export async function feedToday(ctx: Ctx, me: UserRow): Promise<FeedItem[]> {
  const blocked = await blockedIds(ctx, me.id);
  const ids = (await friendIds(ctx, me.id)).filter((id) => !blocked.has(id));
  return todaysFinds(ctx, me.id, ids);
}

/** Valid submissions of `userIds` received this game day, minus photos hidden after reports (only their owner sees those). */
function validToday(ctx: Ctx, viewerId: string, userIds: string[]): Promise<SubmissionRow[]> {
  const now = ctx.clock.now();
  if (!userIds.length) return Promise.resolve([]);
  return ctx.db
    .select()
    .from(submissions)
    .where(
      and(
        inArray(submissions.userId, userIds),
        eq(submissions.status, 'valid'),
        gte(submissions.receivedAt, dayStart(now)),
        lt(submissions.receivedAt, nextDayStart(now)),
        or(isNull(submissions.hiddenAt), eq(submissions.userId, viewerId)),
      ),
    );
}

/** Valid finds today by these users, newest first, with reactions as `viewerId` sees them. Banned users' finds are left out. */
export async function todaysFinds(ctx: Ctx, viewerId: string, userIds: string[]): Promise<FeedItem[]> {
  const subs = await validToday(ctx, viewerId, userIds);
  if (!subs.length) return [];
  const owners = await ctx.db
    .select()
    .from(users)
    .where(inArray(users.id, [...new Set(subs.map((s) => s.userId))]));
  const byId = new Map(owners.filter((u) => !u.bannedAt).map((u) => [u.id, u]));
  const [info, reactions] = await Promise.all([
    dailyWordInfo(ctx, [...new Set(subs.map((s) => s.dailyWordId))]),
    reactionsFor(
      ctx,
      viewerId,
      subs.map((s) => s.id),
    ),
  ]);
  return subs
    .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())
    .flatMap((s) => {
      const owner = byId.get(s.userId);
      const word = info.get(s.dailyWordId);
      return owner && word ? [toFeedItem(s, owner, word, ctx.storage, reactions.get(s.id)!)] : [];
    });
}
