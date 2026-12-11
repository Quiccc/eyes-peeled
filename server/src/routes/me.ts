import { Router } from 'express';
import { z } from 'zod';

import type { BugReportRequest, DeleteAccountRequest, NotificationPrefs, User, UserProfile } from '@shared/types';

import type { Ctx } from '../context';
import { badRequest } from '../lib/errors';
import { toSelf } from '../lib/present';
import { isJpeg, jpegUpload, jpegWithFieldUpload } from '../lib/upload';
import { zCleanText, zNote } from '../lib/validation';
import { me, requireAuth } from '../middleware/auth';
import { clearAvatar, deleteAccount, setAvatar, setUsername } from '../services/account';
import { fileBugReport } from '../services/bug-reports';
import { localeOf } from '../i18n/locale';
import { profileOf } from '../services/profile';
import { getPrefs, registerToken, removeToken, updatePrefs } from '../services/push';
import { syncPremium } from '../services/revenuecat';

/** Largest profile picture accepted. The app sends 512px square JPEGs, well under 100 KB. */
export const MAX_AVATAR_BYTES = 1024 * 1024;

const avatarUpload = jpegUpload(MAX_AVATAR_BYTES);

/** Largest bug-report screenshot accepted. The app sends JPEGs of at most 1600px, usually under 500 KB. */
export const MAX_SCREENSHOT_BYTES = 4 * 1024 * 1024;

const bugUpload = jpegWithFieldUpload(MAX_SCREENSHOT_BYTES);

/** A device detail from the app: one line, at most 100 characters; empty means unknown. */
const zDevice = zCleanText(100)
  .transform((v) => v || undefined)
  .optional();

const zBugReport = z.object({
  description: zNote(2000).pipe(z.string().min(10, 'Describe the bug in at least 10 characters.')),
  appVersion: zDevice,
  build: zDevice,
  platform: zDevice,
  osVersion: zDevice,
  deviceModel: zDevice,
  locale: zDevice,
}) satisfies z.ZodType<BugReportRequest, unknown>;

export function meRoutes(ctx: Ctx) {
  const r = Router();
  const auth = requireAuth(ctx);

  r.get('/me', auth, (req, res) => {
    res.json(toSelf(me(req), ctx.storage) satisfies User);
  });

  r.patch('/me', auth, async (req, res) => {
    const { username } = z.object({ username: z.string().max(50) }).parse(req.body);
    res.json(toSelf(await setUsername(ctx, me(req), username), ctx.storage) satisfies User);
  });

  r.put('/me/push-token', auth, async (req, res) => {
    const body = z
      .object({ token: z.string().max(300), platform: z.enum(['ios', 'android']), timeZone: z.string().max(64).optional() })
      .parse(req.body);
    await registerToken(ctx, me(req), body, localeOf(res));
    res.status(204).end();
  });

  r.delete('/me/push-token', auth, async (req, res) => {
    const { token } = z.object({ token: z.string().max(300) }).parse(req.body ?? {});
    await removeToken(ctx, me(req), token);
    res.status(204).end();
  });

  r.get('/me/notifications', auth, async (req, res) => {
    res.json((await getPrefs(ctx, me(req).id)) satisfies NotificationPrefs);
  });

  r.patch('/me/notifications', auth, async (req, res) => {
    const patch = z
      .object({
        daily: z.boolean(),
        friendRequests: z.boolean(),
        leaderboard: z.boolean(),
        reactions: z.boolean(),
        streak: z.boolean(),
        friendActivity: z.boolean(),
      })
      .partial()
      .strict()
      .parse(req.body);
    res.json((await updatePrefs(ctx, me(req), patch)) satisfies NotificationPrefs);
  });

  r.delete('/me', auth, async (req, res) => {
    const body: DeleteAccountRequest = z
      .object({ appleAuthorizationCode: z.string().min(1).max(2000).optional() })
      .parse(req.body ?? {});
    await deleteAccount(ctx, me(req), body);
    res.status(204).end();
  });

  r.put('/me/avatar', auth, avatarUpload.single('photo'), async (req, res) => {
    const file = req.file;
    if (!file) throw badRequest('Attach the picture in the "photo" field.');
    if (!isJpeg(file.buffer)) throw badRequest('The picture must be a JPEG.');
    res.json(toSelf(await setAvatar(ctx, me(req), file.buffer), ctx.storage) satisfies User);
  });

  r.delete('/me/avatar', auth, async (req, res) => {
    res.json(toSelf(await clearAvatar(ctx, me(req).id), ctx.storage) satisfies User);
  });

  r.post('/bug-reports', auth, bugUpload.single('screenshot'), async (req, res) => {
    const raw = (req.body as Record<string, unknown> | undefined)?.report;
    let json: unknown;
    try {
      json = JSON.parse(typeof raw === 'string' ? raw : '');
    } catch {
      throw badRequest('Put the report as JSON in the "report" field.');
    }
    const report = zBugReport.parse(json);
    if (req.file && !isJpeg(req.file.buffer)) throw badRequest('The screenshot must be a JPEG.');
    await fileBugReport(ctx, me(req), report, req.file?.buffer);
    res.status(204).end();
  });

  r.get('/me/profile', auth, async (req, res) => {
    res.json((await profileOf(ctx, me(req), me(req))) satisfies UserProfile);
  });

  r.post('/me/purchases/sync', auth, async (req, res) => {
    res.json(toSelf(await syncPremium(ctx, me(req)), ctx.storage) satisfies User);
  });

  return r;
}
