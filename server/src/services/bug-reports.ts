import { randomUUID } from 'node:crypto';

import { and, count, desc, eq, gte, lt } from 'drizzle-orm';

import type { BugReportRequest } from '@shared/types';

import type { Ctx } from '../context';
import { bugReports, users, type UserRow } from '../db/schema';
import type { BugReportStatus } from '../domain/enums';
import type { AdminBugReport } from '../dto/admin';
import { notFound } from '../lib/errors';
import { logger } from '../lib/logger';

/**
 * Bugs players report from the app, for the admin panel's Bugs page and the admin alert emails.
 * Player text only ever reaches the database as bound parameters.
 */

/** Bug reports one player can file per 24 hours; more are accepted quietly and not stored. */
const MAX_PER_DAY = 5;
/** Longest side of a stored screenshot. */
const SCREENSHOT_SIDE = 1600;
/** Bug reports per page in the admin panel. */
const PAGE = 50;
const DAY_MS = 86_400_000;

export async function fileBugReport(ctx: Ctx, reporter: UserRow, report: BugReportRequest, screenshot?: Buffer): Promise<void> {
  // Checked first, so a bad picture is a 400 even when the report wouldn't be kept.
  const image = screenshot ? await ctx.images.normalize(screenshot, { maxSide: SCREENSHOT_SIDE }) : null;

  const [today] = await ctx.db
    .select({ n: count() })
    .from(bugReports)
    .where(and(eq(bugReports.reporterId, reporter.id), gte(bugReports.createdAt, new Date(ctx.clock.now().getTime() - DAY_MS))));
  if ((today?.n ?? 0) >= MAX_PER_DAY) return;

  const id = randomUUID();
  // Under the player's folder, so deleting the account deletes it too.
  const screenshotKey = image ? `${reporter.id}/bug-${id}.jpg` : null;
  if (image && screenshotKey) await ctx.storage.put(screenshotKey, image);
  await ctx.db.insert(bugReports).values({
    id,
    reporterId: reporter.id,
    description: report.description,
    screenshotKey,
    appVersion: report.appVersion ?? null,
    build: report.build ?? null,
    platform: report.platform ?? null,
    osVersion: report.osVersion ?? null,
    deviceModel: report.deviceModel ?? null,
    locale: report.locale ?? null,
    createdAt: ctx.clock.now(),
  });
  logger.info({ bugReport: id }, 'bug reported');
}

/** Open or closed bug reports, newest first, 50 at a time (`before`: the createdAt of the last one shown). */
export async function listBugReports(ctx: Ctx, opts: { status: BugReportStatus; before?: Date }): Promise<AdminBugReport[]> {
  const rows = await ctx.db
    .select({ report: bugReports, reporter: users.username })
    .from(bugReports)
    .leftJoin(users, eq(users.id, bugReports.reporterId))
    .where(and(eq(bugReports.status, opts.status), opts.before ? lt(bugReports.createdAt, opts.before) : undefined))
    .orderBy(desc(bugReports.createdAt))
    .limit(PAGE);
  return rows.map(({ report: b, reporter }) => ({
    id: b.id,
    status: b.status,
    description: b.description,
    screenshotUrl: b.screenshotKey ? ctx.storage.signedUrl(b.screenshotKey) : null,
    reporter,
    device: {
      appVersion: b.appVersion,
      build: b.build,
      platform: b.platform,
      osVersion: b.osVersion,
      deviceModel: b.deviceModel,
      locale: b.locale,
    },
    createdAt: b.createdAt.toISOString(),
    closedAt: b.closedAt?.toISOString() ?? null,
  }));
}

/** Close (read and dealt with) or reopen a bug report. */
export async function setBugReportStatus(ctx: Ctx, id: string, status: BugReportStatus): Promise<void> {
  const updated = await ctx.db
    .update(bugReports)
    .set({ status, closedAt: status === 'closed' ? ctx.clock.now() : null })
    .where(eq(bugReports.id, id))
    .returning({ id: bugReports.id });
  if (!updated.length) throw notFound('Bug report not found.');
}
