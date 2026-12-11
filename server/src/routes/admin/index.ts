import { Router } from 'express';
import { z } from 'zod';

import type { Ctx } from '../../context';
import { notFound } from '../../lib/errors';
import { endAdminSession, requireAdmin, startAdminSession } from '../../middleware/admin';
import { moderationRoutes } from './moderation';
import { panelRoutes } from './panel';
import { playerRoutes } from './players';

/** /admin/*: moderation (Apple guideline 1.2) and the admin panel's API. Needs ADMIN_TOKEN. */
export function adminRoutes(ctx: Ctx) {
  const admin = requireAdmin(ctx);
  const r = Router();

  /** Sign in: ADMIN_TOKEN, plus an authenticator code when ADMIN_TOTP_SECRET is set. A wrong one is a 404. */
  r.post('/admin/session', async (req, res) => {
    const body = z
      .object({ token: z.string().max(500), code: z.string().max(10).optional() })
      .safeParse(req.body ?? {});
    const session = body.success ? await startAdminSession(ctx, body.data.token, body.data.code, req.ip) : null;
    if (!session) throw notFound();
    res.json(session);
  });

  r.post('/admin/session/end', admin, async (req, res) => {
    await endAdminSession(ctx, req);
    res.status(204).end();
  });

  return r.use(moderationRoutes(ctx, admin), panelRoutes(ctx, admin), playerRoutes(ctx, admin));
}
