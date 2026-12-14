import { and, asc, count, countDistinct, desc, eq, gte, inArray, isNotNull, isNull, lt, max, min, ne, or, sql, type SQL } from 'drizzle-orm';

import type { MyReports } from '@shared/types';

import { revokeRefreshTokens } from '../auth/tokens';
import type { Ctx } from '../context';
import { dailyWords, reports, submissionReactions, submissions, users, words, type UserRow } from '../db/schema';
import type { ReportKind, ReportReason, ReportStatus, ReviewDecision } from '../domain/enums';
import type { AdminReportCounts, AdminReportGroup } from '../dto/admin';
import { HttpError, notFound } from '../lib/errors';
import { logger } from '../lib/logger';
import { isForeignKeyViolation, isUniqueViolation } from '../lib/sql';
import { clearAvatar } from './account';
import { recomputeCombos } from './combos';
import { dailyWordById } from './daily-words';
import { invalidateStandings } from './leaderboard';
import { notifyLater } from './push';
import { relation, visibleUser } from './relationships';
import { markValid, verdictMessage } from './verification';

/**
 * Reports and the actions on them (Apple guideline 1.2: act on reports within 24 hours).
 *
 * Every query here takes player text (the report note) and admin input only as bound parameters, through
 * Drizzle's query builder or `sql` template values. Never build SQL from strings (no `sql.raw`).
 */

/** Groups per page in the admin queue. */
const GROUPS_PAGE = 50;
/** Reports one player can file per 24 hours. */
const MAX_REPORTS_PER_DAY = 20;
/** A photo reported by this many different players is hidden from everyone but its owner until an admin looks. */
export const AUTO_HIDE_REPORTERS = 3;
const DAY_MS = 86_400_000;

type Tx = Parameters<Parameters<Ctx['db']['transaction']>[0]>[0];

// ---- filing ----------------------------------------------------------------------

export type NewReport = { submissionId?: string; userId?: string; reason: ReportReason; note?: string | null };

/** A player reports a photo and/or a user. */
export async function fileReport(ctx: Ctx, reporter: UserRow, report: NewReport): Promise<void> {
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
    await ctx.db.insert(reports).values({
      reporterId: reporter.id,
      submissionId: report.submissionId,
      userId: report.userId,
      reason: report.reason,
      note: report.note || null,
      createdAt: ctx.clock.now(),
    });
  } catch (e) {
    // The photo or user was deleted meanwhile: nothing to moderate.
    if (!isForeignKeyViolation(e)) throw e;
    return;
  }
  if (report.submissionId && report.reason !== 'wrong_result') await maybeHide(ctx, report.submissionId);
}

/** What the player has open reports about (GET /reports/mine): the app shows those as already reported. */
export async function myOpenReports(ctx: Ctx, reporter: UserRow): Promise<MyReports> {
  const rows = await ctx.db
    .selectDistinct({ submissionId: reports.submissionId, userId: reports.userId })
    .from(reports)
    .where(and(eq(reports.reporterId, reporter.id), eq(reports.status, 'open')));
  return {
    submissionIds: [...new Set(rows.flatMap((r) => (r.submissionId ? [r.submissionId] : [])))],
    userIds: [...new Set(rows.flatMap((r) => (!r.submissionId && r.userId ? [r.userId] : [])))],
  };
}

/** A player can report what the app shows them: their own photos, friends' finds, and players they can see. */
async function canReport(ctx: Ctx, reporter: UserRow, report: NewReport): Promise<boolean> {
  if (report.userId && report.userId !== reporter.id) {
    try {
      await visibleUser(ctx, reporter.id, report.userId);
    } catch {
      return false;
    }
    // Only friends see a player's finds, so only a friend can say the player cheats (a photo report covers the rest).
    if (
      report.reason === 'cheating' &&
      !report.submissionId &&
      (await relation(ctx, reporter.id, report.userId)).status !== 'friends'
    ) {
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
    // Only the photo's owner can say the checker got it wrong.
    if (report.reason === 'wrong_result') return sub.userId === reporter.id;
    if (sub.userId !== reporter.id && (await relation(ctx, reporter.id, sub.userId)).status !== 'friends') return false;
  }
  return true;
}

/** Hide a valid find once enough different players have open reports about it. Its points stay. */
async function maybeHide(ctx: Ctx, submissionId: string): Promise<void> {
  const [row] = await ctx.db
    .select({ n: countDistinct(reports.reporterId) })
    .from(reports)
    .where(and(eq(reports.submissionId, submissionId), eq(reports.status, 'open'), ne(reports.reason, 'wrong_result')));
  if ((row?.n ?? 0) < AUTO_HIDE_REPORTERS) return;
  const hidden = await ctx.db
    .update(submissions)
    .set({ hiddenAt: ctx.clock.now() })
    .where(and(eq(submissions.id, submissionId), isNull(submissions.hiddenAt)))
    .returning({ id: submissions.id });
  if (hidden.length) logger.info({ submissionId, reporters: row?.n }, 'photo hidden after reports');
}

// ---- the admin queue ------------------------------------------------------------

/** Which reports make a group show up under a Moderation tab. */
function kindFilter(kind: ReportKind): SQL | undefined {
  if (kind === 'disputed') return eq(reports.reason, 'wrong_result');
  if (kind === 'photo') {
    return and(isNotNull(reports.submissionId), ne(reports.reason, 'wrong_result'), ne(reports.reason, 'auto_flag'));
  }
  if (kind === 'auto') return eq(reports.reason, 'auto_flag');
  if (kind === 'player') return isNull(reports.submissionId);
  return undefined;
}

/**
 * Open, dismissed or actioned reports, grouped by photo (or by player), 50 at a time. `newest`: most
 * recently reported first, paged with `before` (the last group's lastAt). `oldest`: the longest-waiting
 * first, paged with `offset`.
 */
export async function listReportGroups(
  ctx: Ctx,
  opts: { status: ReportStatus; reason?: ReportReason; kind?: ReportKind; order?: 'newest' | 'oldest'; before?: Date; offset?: number },
): Promise<AdminReportGroup[]> {
  // A report about a photo belongs to the photo's group; one about a player (no photo) to the player's.
  const playerId = sql<string | null>`case when ${reports.submissionId} is null then ${reports.userId} end`;
  const lastAt = max(reports.createdAt);
  const firstAt = min(reports.createdAt);
  const oldest = opts.order === 'oldest';
  const keys = await ctx.db
    .select({ submissionId: reports.submissionId, userId: playerId, lastAt })
    .from(reports)
    .where(and(eq(reports.status, opts.status), opts.reason ? eq(reports.reason, opts.reason) : undefined, kindFilter(opts.kind ?? 'all')))
    .groupBy(reports.submissionId, playerId)
    .having(!oldest && opts.before ? lt(lastAt, opts.before) : undefined)
    .orderBy(...(oldest ? [asc(firstAt), asc(reports.submissionId), asc(playerId)] : [desc(lastAt)]))
    .limit(GROUPS_PAGE)
    .offset(oldest ? (opts.offset ?? 0) : 0);
  if (!keys.length) return [];

  const subIds = keys.flatMap((k) => (k.submissionId ? [k.submissionId] : []));
  const playerIds = keys.flatMap((k) => (!k.submissionId && k.userId ? [k.userId] : []));
  // Reports whose photo and player were both deleted point at nothing; they share one card.
  const orphans = keys.some((k) => !k.submissionId && !k.userId);

  // Every report in those groups with this status (not only the filtered reason), so the card is complete.
  const items = await ctx.db
    .select({ report: reports, reporter: users.username })
    .from(reports)
    .leftJoin(users, eq(users.id, reports.reporterId))
    .where(
      and(
        eq(reports.status, opts.status),
        or(
          subIds.length ? inArray(reports.submissionId, subIds) : undefined,
          playerIds.length ? and(isNull(reports.submissionId), inArray(reports.userId, playerIds)) : undefined,
          orphans ? and(isNull(reports.submissionId), isNull(reports.userId)) : undefined,
        ),
      ),
    )
    .orderBy(desc(reports.createdAt));

  const subs = subIds.length
    ? await ctx.db
        .select({ sub: submissions, word: words.label })
        .from(submissions)
        .innerJoin(dailyWords, eq(dailyWords.id, submissions.dailyWordId))
        .innerJoin(words, eq(words.id, dailyWords.wordId))
        .where(inArray(submissions.id, subIds))
    : [];
  const subById = new Map(subs.map((s) => [s.sub.id, s]));

  const targetIds = [...new Set([...playerIds, ...subs.map((s) => s.sub.userId)])];
  const [targets, reportCounts, removedCounts] = targetIds.length
    ? await Promise.all([
        ctx.db
          .select({ id: users.id, username: users.username, bannedAt: users.bannedAt, avatarKey: users.avatarKey })
          .from(users)
          .where(inArray(users.id, targetIds)),
        // Reports about the player, or about any of their photos.
        ctx.db
          .select({ id: sql<string>`coalesce(${submissions.userId}, ${reports.userId})`, n: count() })
          .from(reports)
          .leftJoin(submissions, eq(submissions.id, reports.submissionId))
          .where(or(inArray(reports.userId, targetIds), inArray(submissions.userId, targetIds)))
          .groupBy(sql`coalesce(${submissions.userId}, ${reports.userId})`),
        ctx.db
          .select({ id: submissions.userId, n: count() })
          .from(submissions)
          .where(and(inArray(submissions.userId, targetIds), eq(submissions.status, 'removed')))
          .groupBy(submissions.userId),
      ])
    : [[], [], []];
  const targetById = new Map(targets.map((u) => [u.id, u]));
  const reportsOf = new Map(reportCounts.map((r) => [r.id, r.n]));
  const removedOf = new Map(removedCounts.map((r) => [r.id, r.n]));

  return keys.map((k): AdminReportGroup => {
    const mine = items.filter((i) =>
      k.submissionId ? i.report.submissionId === k.submissionId : !i.report.submissionId && i.report.userId === k.userId,
    );
    const s = k.submissionId ? subById.get(k.submissionId) : undefined;
    const targetId = s?.sub.userId ?? k.userId;
    const target = targetId ? targetById.get(targetId) : undefined;
    const times = mine.length ? mine.map((i) => i.report.createdAt.getTime()) : [new Date(k.lastAt ?? ctx.clock.now()).getTime()];
    return {
      key: k.submissionId ? `s:${k.submissionId}` : k.userId ? `u:${k.userId}` : 'deleted',
      status: opts.status,
      submission: s
        ? {
            id: s.sub.id,
            userId: s.sub.userId,
            status: s.sub.status,
            confidence: s.sub.confidence,
            source: s.sub.source,
            attestation: s.sub.attestation,
            word: s.word,
            imageUrl: s.sub.imageKey ? ctx.storage.signedUrl(s.sub.imageKey) : null,
            hiddenAt: s.sub.hiddenAt?.toISOString() ?? null,
            receivedAt: s.sub.receivedAt.toISOString(),
          }
        : null,
      target: target
        ? {
            id: target.id,
            username: target.username,
            bannedAt: target.bannedAt?.toISOString() ?? null,
            avatarUrl: target.avatarKey ? ctx.storage.signedUrl(target.avatarKey) : null,
          }
        : null,
      reports: mine.map((i) => ({
        id: i.report.id,
        reason: i.report.reason,
        note: i.report.note,
        createdAt: i.report.createdAt.toISOString(),
        reporter: i.reporter,
        review: i.report.review,
      })),
      reporterCount: new Set(mine.map((i) => i.report.reporterId).filter(Boolean)).size,
      firstAt: new Date(Math.min(...times)).toISOString(),
      lastAt: new Date(Math.max(...times)).toISOString(),
      history: { reports: targetId ? (reportsOf.get(targetId) ?? 0) : 0, removedPhotos: targetId ? (removedOf.get(targetId) ?? 0) : 0 },
    };
  });
}

/**
 * Close the open reports matching `where`. When something was done about them, each reporter hears
 * "thanks, we took action" once per `key` (never what was done). Owners who disputed their own photo's
 * result get no such push: their answer comes from `reviewSubmission`.
 */
async function closeReports(ctx: Ctx, where: SQL | undefined, outcome: 'dismissed' | 'actioned', key: string): Promise<void> {
  const closed = await ctx.db
    .update(reports)
    .set({ status: outcome, closedAt: ctx.clock.now() })
    .where(and(eq(reports.status, 'open'), where))
    .returning({ reporterId: reports.reporterId, reason: reports.reason });
  if (outcome !== 'actioned') return;
  const reporters = closed.flatMap((r) => (r.reporterId && r.reason !== 'wrong_result' ? [r.reporterId] : []));
  notifyLater(ctx, reporters, { kind: 'report_actioned', key, url: '/' });
}

const aboutPhoto = (id: string) => eq(reports.submissionId, id);
const aboutPlayer = (id: string) => and(isNull(reports.submissionId), eq(reports.userId, id));

/** The admin looked at a group and closes it as it stands: nothing wrong (`dismissed`) or handled (`actioned`). */
export async function closeGroup(
  ctx: Ctx,
  target: { submissionId: string } | { userId: string } | { deleted: true },
  outcome: 'dismissed' | 'actioned',
): Promise<void> {
  if ('submissionId' in target) await closeReports(ctx, aboutPhoto(target.submissionId), outcome, `s:${target.submissionId}`);
  else if ('userId' in target) await closeReports(ctx, aboutPlayer(target.userId), outcome, `u:${target.userId}`);
  else await closeReports(ctx, and(isNull(reports.submissionId), isNull(reports.userId)), outcome, 'deleted');
}

// ---- actions ----------------------------------------------------------------------

/** Hide a photo: it leaves feeds, and its points (and any combo it made) leave the leaderboard. */
export async function removeSubmission(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.db.transaction(async (tx) => {
    const [removed] = await tx
      .update(submissions)
      .set({ status: 'removed', points: 0, comboPoints: 0, rank: null })
      .where(eq(submissions.id, id))
      .returning({ imageKey: submissions.imageKey, userId: submissions.userId, dailyWordId: submissions.dailyWordId });
    if (!removed) return null;
    await leaveTheDay(tx, id, removed);
    return removed;
  });
  if (!row) throw notFound('Submission not found.');
  invalidateStandings(ctx);
  if (row.imageKey) await ctx.storage.delete(row.imageKey);
  await closeReports(ctx, aboutPhoto(id), 'actioned', `s:${id}`);
}

/** A find left the game (removed or rejected on review): drop its reactions and replay the day's combos. */
async function leaveTheDay(tx: Tx, id: string, sub: { userId: string; dailyWordId: string }): Promise<void> {
  // The find is only re-marked, so its reactions don't cascade.
  await tx.delete(submissionReactions).where(eq(submissionReactions.submissionId, id));
  const [day] = await tx.select({ date: dailyWords.date }).from(dailyWords).where(eq(dailyWords.id, sub.dailyWordId));
  if (day) await recomputeCombos(tx, sub.userId, day.date);
}

/** A hidden photo turned out to be fine: show it again and dismiss the reports that hid it. */
export async function unhideSubmission(ctx: Ctx, id: string): Promise<void> {
  const [row] = await ctx.db.update(submissions).set({ hiddenAt: null }).where(eq(submissions.id, id)).returning({ id: submissions.id });
  if (!row) throw notFound('Submission not found.');
  // A wrong-result report on the same photo still needs its own review.
  await closeReports(ctx, and(aboutPhoto(id), ne(reports.reason, 'wrong_result')), 'dismissed', `s:${id}`);
}

/** Take down a profile picture the player uploaded. The app shows their initial instead. */
export async function removeAvatar(ctx: Ctx, id: string): Promise<void> {
  await clearAvatar(ctx, id);
  await closeReports(
    ctx,
    and(aboutPlayer(id), inArray(reports.reason, ['offensive_picture', 'inappropriate'])),
    'actioned',
    `u:${id}`,
  );
}

/** Ban: blocks sign-in and API access, hides the user everywhere. Closes every report about them. */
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
  const theirPhotos = ctx.db.select({ id: submissions.id }).from(submissions).where(eq(submissions.userId, id));
  await closeReports(ctx, or(eq(reports.userId, id), inArray(reports.submissionId, theirPhotos)), 'actioned', `u:${id}`);
}

export async function unbanUser(ctx: Ctx, id: string): Promise<void> {
  const [row] = await ctx.db.update(users).set({ bannedAt: null }).where(eq(users.id, id)).returning({ id: users.id });
  if (!row) throw notFound('User not found.');
  invalidateStandings(ctx);
}

// ---- wrong-result review ----------------------------------------------------------

const conflict = (message: string) => new HttpError(409, 'conflict', message);

/**
 * The admin's decision on a photo whose owner said the checker got it wrong: `accept` makes a rejected
 * photo a find (with the points it would have had), `reject` takes an accepted one out of the game, and
 * `keep` leaves the verdict. Closes the wrong-result reports and tells the owner. Also the decision on an
 * automatic flag (a find that passed but looks suspicious): `reject` or `keep`; those have no reporter to tell.
 */
export async function reviewSubmission(ctx: Ctx, id: string, decision: ReviewDecision): Promise<void> {
  const [sub] = await ctx.db.select().from(submissions).where(eq(submissions.id, id));
  if (!sub) throw notFound('Submission not found.');
  const word = await dailyWordById(ctx, sub.dailyWordId);
  if (!word) throw notFound('Submission not found.');

  if (decision === 'accept') {
    if (sub.status === 'valid') throw conflict('This photo already counts.');
    // Only photos the checker judged: not exact duplicates, second finds or failed checks.
    if (sub.status !== 'invalid' || !sub.imageKey || (sub.messageCode && sub.messageCode !== 'not_spotted' && sub.messageCode !== 'rejected_on_review')) {
      throw conflict('Only a photo the checker rejected can be accepted.');
    }
    try {
      if (!(await markValid(ctx, sub, word, 'invalid'))) throw conflict('The photo changed meanwhile. Reload and try again.');
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict('The player already has a find for this word.');
      throw e;
    }
    invalidateStandings(ctx);
  } else if (decision === 'reject') {
    if (sub.status !== 'valid') throw conflict('Only a photo that counts can be rejected.');
    const changed = await ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .update(submissions)
        .set({ status: 'invalid', points: 0, comboPoints: 0, rank: null, hiddenAt: null, ...verdictMessage('rejected_on_review', word) })
        .where(and(eq(submissions.id, id), eq(submissions.status, 'valid')))
        .returning({ id: submissions.id });
      if (row) await leaveTheDay(tx, id, sub);
      return !!row;
    });
    if (!changed) throw conflict('The photo changed meanwhile. Reload and try again.');
    invalidateStandings(ctx);
  }

  const closed = await ctx.db
    .update(reports)
    .set({ status: decision === 'keep' ? 'dismissed' : 'actioned', review: decision, closedAt: ctx.clock.now() })
    .where(and(eq(reports.submissionId, id), eq(reports.status, 'open'), inArray(reports.reason, ['wrong_result', 'auto_flag'])))
    .returning({ reporterId: reports.reporterId });
  const owners = closed.flatMap((r) => (r.reporterId ? [r.reporterId] : []));
  const kind = decision === 'accept' ? 'review_accepted' : decision === 'reject' ? 'review_rejected' : 'review_kept';
  notifyLater(ctx, owners, { kind, key: `review:${id}`, url: '/' });
}

/** How many report groups with this status each Moderation tab holds. */
export async function reportCounts(ctx: Ctx, status: ReportStatus): Promise<AdminReportCounts> {
  const group = sql`coalesce(${reports.submissionId}::text, 'u:' || ${reports.userId}::text, 'deleted')`;
  const counted = (filter?: SQL) =>
    filter
      ? sql<number>`(count(distinct ${group}) filter (where ${filter}))::int`.mapWith(Number)
      : sql<number>`count(distinct ${group})::int`.mapWith(Number);
  const [row] = await ctx.db
    .select({
      all: counted(),
      disputed: counted(kindFilter('disputed')),
      photo: counted(kindFilter('photo')),
      player: counted(kindFilter('player')),
      auto: counted(kindFilter('auto')),
    })
    .from(reports)
    .where(eq(reports.status, status));
  return { all: row?.all ?? 0, disputed: row?.disputed ?? 0, photo: row?.photo ?? 0, player: row?.player ?? 0, auto: row?.auto ?? 0 };
}
