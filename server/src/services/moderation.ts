import { and, count, desc, eq, gte, inArray, isNull } from 'drizzle-orm';

import { revokeRefreshTokens } from '../auth/tokens';
import type { Ctx } from '../context';
import { dailyWords, reports, submissionReactions, submissions, users, type UserRow } from '../db/schema';
import type { ReportReason, ReportStatus } from '../domain/enums';
import type { AdminReport } from '../dto/admin';
import { notFound } from '../lib/errors';
import { isForeignKeyViolation } from '../lib/sql';
import { clearAvatar } from './account';
import { recomputeCombos } from './combos';
import { invalidateStandings } from './leaderboard';
import { relation, visibleUser } from './relationships';

/** Reports and the actions on them (Apple guideline 1.2: act on reports within 24 hours). */

const REPORTS_LIMIT = 200;
/** Reports one player can file per 24 hours. */
const MAX_REPORTS_PER_DAY = 20;
const DAY_MS = 86_400_000;

/** A player reports a photo and/or a user. */
export async function fileReport(
  ctx: Ctx,
  reporter: UserRow,
  report: { submissionId?: string; userId?: string; reason: ReportReason },
): Promise<void> {
  // Reports the player couldn't have made from the app, repeats, and floods are accepted quietly but
  // not stored, so the answer doesn't reveal what exists and one account can't bury real reports.
  if (!(await canReport(ctx, reporter, report))) return;
  const [today] = await ctx.db
    .select({ n: count() })
    .from(reports)
    .where(and(eq(reports.reporterId, reporter.id), gte(reports.createdAt, new Date(ctx.clock.now().getTime() - DAY_MS))));
  if ((today?.n ?? 0) >= MAX_REPORTS_PER_DAY) return;
  const [repeat] = await ctx.db
    .select({ id: reports.id })
    .from(reports)
    .where(
      and(
        eq(reports.reporterId, reporter.id),
        eq(reports.status, 'open'),
        report.submissionId ? eq(reports.submissionId, report.submissionId) : isNull(reports.submissionId),
        report.userId ? eq(reports.userId, report.userId) : isNull(reports.userId),
      ),
    );
  if (repeat) return;
  try {
    await ctx.db.insert(reports).values({ reporterId: reporter.id, ...report });
  } catch (e) {
    // The photo or user was deleted meanwhile: nothing to moderate.
    if (!isForeignKeyViolation(e)) throw e;
  }
}

/** A player can report what the app shows them: their own photos, friends' finds, and players they can see. */
async function canReport(ctx: Ctx, reporter: UserRow, report: { submissionId?: string; userId?: string }): Promise<boolean> {
  if (report.userId && report.userId !== reporter.id) {
    try {
      await visibleUser(ctx, reporter.id, report.userId);
    } catch {
      return false;
    }
  }
  if (report.submissionId) {
    const [sub] = await ctx.db
      .select({ userId: submissions.userId })
      .from(submissions)
      .where(eq(submissions.id, report.submissionId));
    if (!sub) return false;
    if (report.userId && report.userId !== sub.userId) return false;
    if (sub.userId !== reporter.id && (await relation(ctx, reporter.id, sub.userId)).status !== 'friends') return false;
  }
  return true;
}

/** Newest first, with the reported photo and the reported user (named directly, or the photo's owner). */
export async function listReports(ctx: Ctx, status: ReportStatus): Promise<AdminReport[]> {
  const rows = await ctx.db
    .select({ report: reports, submission: submissions })
    .from(reports)
    .leftJoin(submissions, eq(submissions.id, reports.submissionId))
    .where(eq(reports.status, status))
    .orderBy(desc(reports.createdAt))
    .limit(REPORTS_LIMIT);

  const targetOf = (r: (typeof rows)[number]) => r.report.userId ?? r.submission?.userId ?? null;
  const targetIds = [...new Set(rows.map(targetOf).filter((id): id is string => !!id))];
  const targets = targetIds.length
    ? await ctx.db
        .select({ id: users.id, username: users.username, bannedAt: users.bannedAt, avatarKey: users.avatarKey })
        .from(users)
        .where(inArray(users.id, targetIds))
    : [];
  const byId = new Map(targets.map((u) => [u.id, u]));

  return rows.map((row) => {
    const { report, submission } = row;
    const target = byId.get(targetOf(row) ?? '');
    return {
      ...report,
      createdAt: report.createdAt.toISOString(),
      submission: submission
        ? { id: submission.id, userId: submission.userId, status: submission.status, imageUrl: submission.imageKey ? ctx.storage.signedUrl(submission.imageKey) : null }
        : null,
      target: target
        ? {
            id: target.id,
            username: target.username,
            bannedAt: target.bannedAt?.toISOString() ?? null,
            avatarUrl: target.avatarKey ? ctx.storage.signedUrl(target.avatarKey) : null,
          }
        : null,
    };
  });
}

export async function resolveReport(ctx: Ctx, id: string): Promise<void> {
  await ctx.db.update(reports).set({ status: 'resolved' }).where(eq(reports.id, id));
}

/** Hide a photo: it leaves feeds, and its points (and any combo it made) leave the leaderboard. */
export async function removeSubmission(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.db.transaction(async (tx) => {
    const [removed] = await tx
      .update(submissions)
      .set({ status: 'removed', points: 0, comboPoints: 0, rank: null })
      .where(eq(submissions.id, id))
      .returning({ imageKey: submissions.imageKey, userId: submissions.userId, dailyWordId: submissions.dailyWordId });
    if (!removed) return null;
    // The find is only marked removed, so its reactions don't cascade.
    await tx.delete(submissionReactions).where(eq(submissionReactions.submissionId, id));
    const [day] = await tx.select({ date: dailyWords.date }).from(dailyWords).where(eq(dailyWords.id, removed.dailyWordId));
    if (day) await recomputeCombos(tx, removed.userId, day.date);
    return removed;
  });
  if (!row) throw notFound('Submission not found.');
  invalidateStandings(ctx);
  if (row.imageKey) await ctx.storage.delete(row.imageKey);
}

/** Take down a profile picture the player uploaded. The app shows their initial instead. */
export async function removeAvatar(ctx: Ctx, id: string): Promise<void> {
  await clearAvatar(ctx, id);
}

/** Ban: blocks sign-in and API access, hides the user everywhere. */
export async function banUser(ctx: Ctx, id: string): Promise<void> {
  const [row] = await ctx.db.update(users).set({ bannedAt: ctx.clock.now() }).where(eq(users.id, id)).returning({ id: users.id });
  if (!row) throw notFound('User not found.');
  invalidateStandings(ctx);
  await revokeRefreshTokens(ctx, id);
  // Photos still waiting for a verdict must not turn into finds (points, ranks, "passed you" pushes).
  await ctx.db
    .update(submissions)
    .set({ status: 'removed', points: 0, comboPoints: 0, rank: null })
    .where(and(eq(submissions.userId, id), eq(submissions.status, 'pending')));
}

export async function unbanUser(ctx: Ctx, id: string): Promise<void> {
  const [row] = await ctx.db.update(users).set({ bannedAt: null }).where(eq(users.id, id)).returning({ id: users.id });
  if (!row) throw notFound('User not found.');
  invalidateStandings(ctx);
}
