import { and, eq, inArray, isNull, or } from 'drizzle-orm';

import type { ReactionKind, Reactions } from '@shared/types';

import type { Ctx } from '../context';
import { dailyWords, submissionReactions, submissions, users, type UserRow } from '../db/schema';
import { badRequest, notFound } from '../lib/errors';
import { todayGame } from '../lib/time';
import { existingId } from '../lib/validation';
import { notifyLater } from './push';
import { relation, requireUsername } from './relationships';

/** Emoji reactions on friends' finds. Only friends who can see a find in their feed can react to it. */

const findNotFound = () => notFound('Submission not found.');

/** Shown in the push to the find's owner; the app has the same set (components/reaction-bar.tsx). */
const EMOJI: Record<ReactionKind, string> = { fire: '🔥', eyes: '👀', laugh: '😂', wow: '😮', clap: '👏' };

/** The find `viewer` wants to react to: a valid find from today by a friend who isn't banned. */
async function reactableFind(ctx: Ctx, viewer: UserRow, rawId: string): Promise<{ id: string; ownerId: string }> {
  const id = existingId(rawId, findNotFound);
  const [row] = await ctx.db
    .select({ userId: submissions.userId, status: submissions.status, date: dailyWords.date, bannedAt: users.bannedAt })
    .from(submissions)
    .innerJoin(dailyWords, eq(dailyWords.id, submissions.dailyWordId))
    .innerJoin(users, eq(users.id, submissions.userId))
    .where(eq(submissions.id, id));
  if (!row || row.status !== 'valid' || row.bannedAt || row.date !== todayGame(ctx.clock)) throw findNotFound();
  if (row.userId === viewer.id) throw badRequest("You can't react to your own find.");
  if ((await relation(ctx, viewer.id, row.userId)).status !== 'friends') throw findNotFound();
  return { id, ownerId: row.userId };
}

export async function setReaction(ctx: Ctx, viewer: UserRow, rawId: string, kind: ReactionKind): Promise<Reactions> {
  requireUsername(viewer);
  const { id, ownerId } = await reactableFind(ctx, viewer, rawId);
  const now = ctx.clock.now();
  const [existing] = await ctx.db
    .select({ kind: submissionReactions.kind })
    .from(submissionReactions)
    .where(and(eq(submissionReactions.submissionId, id), eq(submissionReactions.userId, viewer.id)));
  await ctx.db
    .insert(submissionReactions)
    .values({ submissionId: id, userId: viewer.id, kind, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: [submissionReactions.submissionId, submissionReactions.userId], set: { kind, updatedAt: now } });
  // A new reaction tells the owner; changing one doesn't. At most one push per find per hour.
  if (!existing) {
    notifyLater(ctx, [ownerId], {
      kind: 'reaction',
      key: `${id}:${Math.floor(now.getTime() / 3_600_000)}`,
      params: { name: `@${viewer.username}`, emoji: EMOJI[kind] },
      url: '/profile',
    });
  }
  return (await reactionsFor(ctx, viewer.id, [id])).get(id)!;
}

export async function clearReaction(ctx: Ctx, viewer: UserRow, rawId: string): Promise<Reactions> {
  const { id } = await reactableFind(ctx, viewer, rawId);
  await ctx.db
    .delete(submissionReactions)
    .where(and(eq(submissionReactions.submissionId, id), eq(submissionReactions.userId, viewer.id)));
  return (await reactionsFor(ctx, viewer.id, [id])).get(id)!;
}

/** Reactions on each of `submissionIds` as `viewerId` sees them. Banned players' reactions don't count. */
export async function reactionsFor(ctx: Ctx, viewerId: string, submissionIds: string[]): Promise<Map<string, Reactions>> {
  const result = new Map<string, Reactions>(submissionIds.map((id) => [id, { counts: {}, mine: null }]));
  if (!submissionIds.length) return result;
  const rows = await ctx.db
    .select({ submissionId: submissionReactions.submissionId, userId: submissionReactions.userId, kind: submissionReactions.kind })
    .from(submissionReactions)
    .innerJoin(users, eq(users.id, submissionReactions.userId))
    .where(and(inArray(submissionReactions.submissionId, submissionIds), isNull(users.bannedAt)));
  for (const r of rows) {
    const entry = result.get(r.submissionId)!;
    entry.counts[r.kind] = (entry.counts[r.kind] ?? 0) + 1;
    if (r.userId === viewerId) entry.mine = r.kind;
  }
  return result;
}

/** Drop the reactions `a` and `b` left on each other's finds (when they stop being friends). */
export async function clearReactionsBetween(ctx: Ctx, a: string, b: string): Promise<void> {
  const theirFinds = (owner: string) =>
    ctx.db.select({ id: submissions.id }).from(submissions).where(eq(submissions.userId, owner));
  await ctx.db
    .delete(submissionReactions)
    .where(
      or(
        and(eq(submissionReactions.userId, a), inArray(submissionReactions.submissionId, theirFinds(b))),
        and(eq(submissionReactions.userId, b), inArray(submissionReactions.submissionId, theirFinds(a))),
      ),
    );
}
