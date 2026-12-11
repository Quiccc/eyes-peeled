import { type RequestHandler, Router } from 'express';
import { z } from 'zod';

import type { Ctx } from '../../context';
import { bugReportStatuses, reportKinds, reportReasons, reportStatuses, reviewDecisions } from '../../domain/enums';
import type { AdminBugReport, AdminReportCounts, AdminReportGroup } from '../../dto/admin';
import { listBugReports, setBugReportStatus } from '../../services/bug-reports';
import {
  banUser,
  closeGroup,
  listReportGroups,
  removeAvatar,
  removeSubmission,
  reportCounts,
  reviewSubmission,
  unbanUser,
  unhideSubmission,
} from '../../services/moderation';

const idParam = (id: unknown) => z.uuid().parse(id);

/**
 * The report queue and what to do about it, and the bug reports: close a group, remove the photo or profile picture, show a
 * hidden photo again, review a disputed result, ban or unban the user. Every input is checked by zod
 * (enums, uuids, an ISO date) before it reaches a query.
 */
export function moderationRoutes(ctx: Ctx, admin: RequestHandler) {
  const r = Router();

  r.get('/admin/reports', admin, async (req, res) => {
    const q = z
      .object({
        status: z.enum(reportStatuses).default('open'),
        reason: z.enum(reportReasons).optional(),
        kind: z.enum(reportKinds).default('all'),
        order: z.enum(['newest', 'oldest']).default('newest'),
        before: z.iso.datetime().optional(),
        offset: z.coerce.number().int().min(0).max(100_000).default(0),
      })
      .parse(req.query);
    const groups = await listReportGroups(ctx, {
      status: q.status,
      reason: q.reason,
      kind: q.kind,
      order: q.order,
      before: q.before ? new Date(q.before) : undefined,
      offset: q.offset,
    });
    res.json(groups satisfies AdminReportGroup[]);
  });

  r.get('/admin/reports/counts', admin, async (req, res) => {
    const { status } = z.object({ status: z.enum(reportStatuses).default('open') }).parse(req.query);
    res.json((await reportCounts(ctx, status)) satisfies AdminReportCounts);
  });

  r.post('/admin/report-groups/close', admin, async (req, res) => {
    const body = z
      .union([
        z.object({ submissionId: z.uuid(), outcome: z.enum(['dismissed', 'actioned']) }).strict(),
        z.object({ userId: z.uuid(), outcome: z.enum(['dismissed', 'actioned']) }).strict(),
        // Reports whose photo and player were both deleted.
        z.object({ deleted: z.literal(true), outcome: z.enum(['dismissed', 'actioned']) }).strict(),
      ])
      .parse(req.body);
    const target =
      'submissionId' in body ? { submissionId: body.submissionId } : 'userId' in body ? { userId: body.userId } : { deleted: true as const };
    await closeGroup(ctx, target, body.outcome);
    res.status(204).end();
  });

  r.post('/admin/submissions/:id/remove', admin, async (req, res) => {
    await removeSubmission(ctx, idParam(req.params.id));
    res.status(204).end();
  });

  r.post('/admin/submissions/:id/unhide', admin, async (req, res) => {
    await unhideSubmission(ctx, idParam(req.params.id));
    res.status(204).end();
  });

  r.post('/admin/submissions/:id/review', admin, async (req, res) => {
    const { decision } = z.object({ decision: z.enum(reviewDecisions) }).parse(req.body);
    await reviewSubmission(ctx, idParam(req.params.id), decision);
    res.status(204).end();
  });

  r.post('/admin/users/:id/remove-avatar', admin, async (req, res) => {
    await removeAvatar(ctx, idParam(req.params.id));
    res.status(204).end();
  });

  r.post('/admin/users/:id/ban', admin, async (req, res) => {
    await banUser(ctx, idParam(req.params.id));
    res.status(204).end();
  });

  r.post('/admin/users/:id/unban', admin, async (req, res) => {
    await unbanUser(ctx, idParam(req.params.id));
    res.status(204).end();
  });

  r.get('/admin/bugs', admin, async (req, res) => {
    const q = z
      .object({ status: z.enum(bugReportStatuses).default('open'), before: z.iso.datetime().optional() })
      .parse(req.query);
    const bugs = await listBugReports(ctx, { status: q.status, before: q.before ? new Date(q.before) : undefined });
    res.json(bugs satisfies AdminBugReport[]);
  });

  r.post('/admin/bugs/:id/status', admin, async (req, res) => {
    const { status } = z.object({ status: z.enum(bugReportStatuses) }).strict().parse(req.body);
    await setBugReportStatus(ctx, idParam(req.params.id), status);
    res.status(204).end();
  });

  return r;
}
