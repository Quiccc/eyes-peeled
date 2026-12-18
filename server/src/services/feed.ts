import { and, eq, inArray, isNull, or } from 'drizzle-orm';

import type { FeedItem } from '@shared/types';

import type { Ctx } from '../context';
import { dailyWords, submissions, users, type SubmissionRow, type UserRow } from '../db/schema';
import { toFeedItem } from '../lib/present';
import { dailyWordInfo } from './daily-words';
import { currentDates } from './player-day';
import { reactionsFor } from './reactions';
import { blockedIds, friendIds } from './relationships';

/** Friends' finds today. */

export async function feedToday(ctx: Ctx, me: UserRow): Promise<FeedItem[]> {
  const blocked = await blockedIds(ctx, me.id);
  const ids = (await friendIds(ctx, me.id)).filter((id) => !blocked.has(id));
  return todaysFinds(ctx, me.id, ids);
}

/**
 * Valid submissions of `userIds` for words of each one's current game day (players in other time zones are on
 * other days), minus photos hidden after reports (only their owner sees those).
 */
async function validToday(ctx: Ctx, viewerId: string, userIds: string[]): Promise<SubmissionRow[]> {
  if (!userIds.length) return [];
  const today = await currentDates(ctx, userIds);
  const rows = await ctx.db
    .select({ sub: submissions, date: dailyWords.date })
    .from(submissions)
    .innerJoin(dailyWords, eq(dailyWords.id, submissions.dailyWordId))
    .where(
      and(
        inArray(submissions.userId, userIds),
        eq(submissions.status, 'valid'),
        inArray(dailyWords.date, [...new Set(today.values())]),
        or(isNull(submissions.hiddenAt), eq(submissions.userId, viewerId)),
      ),
    );
  return rows.filter((r) => today.get(r.sub.userId) === r.date).map((r) => r.sub);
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
