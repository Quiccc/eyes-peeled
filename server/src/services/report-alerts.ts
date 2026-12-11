import { and, asc, count, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Ctx } from '../context';
import { bugReports, dailyWords, jobRuns, reports, submissions, users, words } from '../db/schema';
import { logger } from '../lib/logger';
import { oneLine, quoted } from '../lib/mailer';

/**
 * Emails to the admins about reports, so they're handled within Apple's 24 hours: a digest of new
 * reports (at most one every 10 minutes), and one reminder for reports still open after 20 hours.
 * Plain text; player text (notes, usernames) is put on one line and quoted, and never in the subject.
 */

const MINUTE_MS = 60_000;
/** At most one new-report email this often; reports arriving in between wait for the next one. */
export const ALERT_EVERY_MS = 10 * MINUTE_MS;
/** Remind about reports still open this long after they came in (Apple expects action within 24 hours). */
export const REMIND_AFTER_MS = 20 * 60 * MINUTE_MS;
/** Reports listed one by one in an email; the rest are only counted. */
const LISTED = 20;

const reportedUser = alias(users, 'reported_user');
const photoOwner = alias(users, 'photo_owner');

type Line = { id: string; reason: string; note: string | null; target: string | null; word: string | null; isPhoto: boolean };

/** The open reports matching `where`, oldest first, with what they're about. */
async function openReports(ctx: Ctx, where: ReturnType<typeof and>): Promise<Line[]> {
  const rows = await ctx.db
    .select({
      id: reports.id,
      reason: reports.reason,
      note: reports.note,
      submissionId: reports.submissionId,
      reportedName: reportedUser.username,
      ownerName: photoOwner.username,
      word: words.label,
    })
    .from(reports)
    .leftJoin(reportedUser, eq(reportedUser.id, reports.userId))
    .leftJoin(submissions, eq(submissions.id, reports.submissionId))
    .leftJoin(photoOwner, eq(photoOwner.id, submissions.userId))
    .leftJoin(dailyWords, eq(dailyWords.id, submissions.dailyWordId))
    .leftJoin(words, eq(words.id, dailyWords.wordId))
    .where(and(eq(reports.status, 'open'), where))
    .orderBy(asc(reports.createdAt));
  return rows.map((r) => ({
    id: r.id,
    reason: r.reason,
    note: r.note,
    target: r.ownerName ?? r.reportedName,
    word: r.word,
    isPhoto: !!r.submissionId,
  }));
}

function describe(l: Line): string {
  const who = l.target ? `@${oneLine(l.target)}` : 'a deleted player';
  const about = l.isPhoto ? `photo by ${who}${l.word ? ` (word: ${oneLine(l.word)})` : ''}` : `player ${who}`;
  return `- ${l.reason} · ${about}${l.note ? ` · ${quoted(l.note)}` : ''}`;
}

function listing(lines: Line[]): string {
  const shown = lines.slice(0, LISTED).map(describe);
  if (lines.length > LISTED) shown.push(`- …and ${lines.length - LISTED} more`);
  return shown.join('\n');
}

async function summary(ctx: Ctx): Promise<string> {
  const [open] = await ctx.db.select({ n: count() }).from(reports).where(eq(reports.status, 'open'));
  const [hidden] = await ctx.db
    .select({ n: sql<number>`count(distinct ${submissions.id})`.mapWith(Number) })
    .from(submissions)
    .innerJoin(reports, eq(reports.submissionId, submissions.id))
    .where(and(isNotNull(submissions.hiddenAt), eq(reports.status, 'open')));
  return [
    `Open reports: ${open?.n ?? 0}${hidden?.n ? ` (${hidden.n} photo${hidden.n === 1 ? '' : 's'} hidden after reports)` : ''}.`,
    `Review them: ${ctx.env.PUBLIC_BASE_URL}/admin-panel/`,
    'Apple expects reports to be handled within 24 hours.',
  ].join('\n');
}

type Bug = {
  id: string;
  description: string;
  reporter: string | null;
  platform: string | null;
  appVersion: string | null;
  build: string | null;
};

/** Open bug reports not mailed yet, oldest first. */
async function newBugs(ctx: Ctx): Promise<Bug[]> {
  return ctx.db
    .select({
      id: bugReports.id,
      description: bugReports.description,
      reporter: users.username,
      platform: bugReports.platform,
      appVersion: bugReports.appVersion,
      build: bugReports.build,
    })
    .from(bugReports)
    .leftJoin(users, eq(users.id, bugReports.reporterId))
    .where(and(isNull(bugReports.alertedAt), eq(bugReports.status, 'open')))
    .orderBy(asc(bugReports.createdAt));
}

/** One quoted line per bug (cut at 200 characters by `quoted`); the whole text is in the admin panel. */
function bugListing(bugs: Bug[]): string {
  const line = (b: Bug) => {
    const who = b.reporter ? `@${oneLine(b.reporter)}` : 'a deleted player';
    const app = [b.platform, b.appVersion, b.build ? `(${b.build})` : null]
      .filter((v): v is string => !!v)
      .map(oneLine)
      .join(' ');
    return `- ${who}${app ? ` · ${app}` : ''} · ${quoted(b.description)}`;
  };
  const shown = bugs.slice(0, LISTED).map(line);
  if (bugs.length > LISTED) shown.push(`- …and ${bugs.length - LISTED} more`);
  return shown.join('\n');
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Claim the next new-report email: false if one went out less than ALERT_EVERY_MS ago. */
async function claimAlertSlot(ctx: Ctx): Promise<boolean> {
  const now = ctx.clock.now();
  const cutoff = new Date(now.getTime() - ALERT_EVERY_MS).toISOString();
  const claimed = await ctx.db
    .insert(jobRuns)
    .values({ name: 'report_alert', lastKey: now.toISOString() })
    .onConflictDoUpdate({ target: jobRuns.name, set: { lastKey: now.toISOString() }, setWhere: lt(jobRuns.lastKey, cutoff) })
    .returning();
  return claimed.length > 0;
}

/** Run every minute. Does nothing without email set up. Never throws. */
export async function sendReportAlerts(ctx: Ctx): Promise<void> {
  const to = ctx.env.REPORT_ALERT_TO;
  if (!ctx.mailer || !to) return;
  try {
    const fresh = await openReports(ctx, isNull(reports.alertedAt));
    const bugs = await newBugs(ctx);
    if ((fresh.length || bugs.length) && (await claimAlertSlot(ctx))) {
      const parts = [
        ...(fresh.length ? [`${plural(fresh.length, 'new report')}:\n\n${listing(fresh)}\n\n${await summary(ctx)}`] : []),
        ...(bugs.length
          ? [`${plural(bugs.length, 'new bug report')}:\n\n${bugListing(bugs)}\n\nRead them: ${ctx.env.PUBLIC_BASE_URL}/admin-panel/bugs`]
          : []),
      ];
      const subject = [
        ...(fresh.length ? [plural(fresh.length, 'new report')] : []),
        ...(bugs.length ? [plural(bugs.length, 'new bug report')] : []),
      ].join(', ');
      await ctx.mailer.send({ to, subject: `Eyes Peeled: ${subject}`, text: `${parts.join('\n\n---\n\n')}\n` });
      const now = ctx.clock.now();
      if (fresh.length) await ctx.db.update(reports).set({ alertedAt: now }).where(inArray(reports.id, fresh.map((l) => l.id)));
      if (bugs.length) await ctx.db.update(bugReports).set({ alertedAt: now }).where(inArray(bugReports.id, bugs.map((b) => b.id)));
    }

    const cutoff = new Date(ctx.clock.now().getTime() - REMIND_AFTER_MS);
    const late = await openReports(ctx, and(isNull(reports.remindedAt), lt(reports.createdAt, cutoff)));
    if (late.length) {
      await ctx.mailer.send({
        to,
        subject: `Eyes Peeled: ${plural(late.length, 'report')} open for 20+ hours`,
        text: `${plural(late.length, 'report')} came in over 20 hours ago and ${late.length === 1 ? 'is' : 'are'} still open. Apple's 24-hour deadline is close:\n\n${listing(late)}\n\n${await summary(ctx)}\n`,
      });
      await ctx.db.update(reports).set({ remindedAt: ctx.clock.now() }).where(inArray(reports.id, late.map((l) => l.id)));
    }
  } catch (err) {
    // Not marked as sent, so the next run tries again.
    logger.error({ err }, 'report alert email failed');
  }
}
