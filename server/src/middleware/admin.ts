import { createHash, randomBytes } from 'node:crypto';

import { and, eq, gt, isNull, lt } from 'drizzle-orm';
import type { Request, RequestHandler, Response } from 'express';

import type { Ctx } from '../context';
import { adminActions, adminSessions } from '../db/schema';
import { notFound } from '../lib/errors';
import { logger } from '../lib/logger';
import { safeEqual } from '../lib/safe-equal';
import { matchTotp } from '../lib/totp';

/** How long an admin panel sign-in lasts. */
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
/** Request bodies kept in the audit log are cut to this many characters. */
const MAX_AUDIT_BODY = 4000;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const bearer = (req: Request) => {
  const header = req.get('authorization') ?? '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
};

/** Authenticator time steps already used, per server (one process), so a code works once. */
const usedSteps = new WeakMap<Ctx, Set<number>>();

/**
 * Admin sign-in (security-report.md F26): ADMIN_TOKEN plus, when ADMIN_TOTP_SECRET is set, a code from
 * an authenticator app. Returns a session token that lasts 12 hours and ends on sign-out, or null when
 * the token or code is wrong.
 */
export async function startAdminSession(
  ctx: Ctx,
  token: string,
  code: string | undefined,
  ip: string | undefined,
): Promise<{ sessionToken: string; expiresAt: string } | null> {
  const expected = ctx.env.ADMIN_TOKEN;
  if (!expected || !safeEqual(token, expected)) return null;

  const secret = ctx.env.ADMIN_TOTP_SECRET;
  if (secret) {
    const step = matchTotp(secret, code ?? '', ctx.clock.now());
    if (step === null) return null;
    const used = usedSteps.get(ctx) ?? new Set<number>();
    usedSteps.set(ctx, used);
    if (used.has(step)) return null;
    used.add(step);
    for (const s of used) if (s < step - 2) used.delete(s);
  }

  const sessionToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(ctx.clock.now().getTime() + SESSION_TTL_MS);
  await ctx.db.insert(adminSessions).values({ tokenHash: hash(sessionToken), ip: ip ?? null, expiresAt });
  logger.info({ ip }, 'admin signed in');
  return { sessionToken, expiresAt: expiresAt.toISOString() };
}

/** Admin sign-out: the session token stops working at once. */
export async function endAdminSession(ctx: Ctx, req: Request): Promise<void> {
  const token = bearer(req);
  if (!token) return;
  await ctx.db
    .update(adminSessions)
    .set({ revokedAt: ctx.clock.now() })
    .where(and(eq(adminSessions.tokenHash, hash(token)), isNull(adminSessions.revokedAt)));
}

/** Drop sessions that ended over 90 days ago (their audit rows stay, without the session link). */
export async function pruneAdminSessions(ctx: Ctx): Promise<void> {
  await ctx.db.delete(adminSessions).where(lt(adminSessions.expiresAt, new Date(ctx.clock.now().getTime() - 90 * 86_400_000)));
}

function auditBody(body: unknown): unknown {
  if (body === undefined || body === null) return null;
  const text = JSON.stringify(body);
  return text.length > MAX_AUDIT_BODY ? { truncated: text.slice(0, MAX_AUDIT_BODY) } : body;
}

/** Log every change made through the admin API once it has been answered. */
function audit(ctx: Ctx, req: Request, res: Response, sessionId: string | null) {
  if (req.method === 'GET' || req.method === 'HEAD') return;
  res.on('finish', () => {
    ctx.db
      .insert(adminActions)
      .values({
        sessionId,
        ip: req.ip ?? null,
        method: req.method,
        path: req.originalUrl.slice(0, 500),
        body: auditBody(req.body),
        status: res.statusCode,
      })
      .catch((err: unknown) => logger.error({ err }, 'admin audit log failed'));
  });
}

/**
 * Set on `res.locals` once a request passed the admin check, so the guessing limiter (app.ts) skips a
 * signed-in admin's 404s, like a deleted player's page, and counts only failed sign-ins.
 */
export const ADMIN_AUTHED = 'adminAuthed';

/**
 * Admin routes need a session from POST /admin/session. While no authenticator is set up
 * (ADMIN_TOTP_SECRET empty) the bare ADMIN_TOKEN also works, for scripts. Admin routes are off when
 * ADMIN_TOKEN isn't set. Anything wrong gets a 404 like an unknown path, so the admin API doesn't
 * advertise itself.
 */
export function requireAdmin(ctx: Ctx): RequestHandler {
  return async (req, res, next) => {
    const expected = ctx.env.ADMIN_TOKEN;
    const token = bearer(req);
    if (!expected || !token) throw notFound();

    const [session] = await ctx.db
      .select({ id: adminSessions.id })
      .from(adminSessions)
      .where(
        and(
          eq(adminSessions.tokenHash, hash(token)),
          isNull(adminSessions.revokedAt),
          gt(adminSessions.expiresAt, ctx.clock.now()),
        ),
      );
    if (session) {
      audit(ctx, req, res, session.id);
      res.locals[ADMIN_AUTHED] = true;
      return next();
    }
    if (!ctx.env.ADMIN_TOTP_SECRET && safeEqual(token, expected)) {
      audit(ctx, req, res, null);
      res.locals[ADMIN_AUTHED] = true;
      return next();
    }
    throw notFound();
  };
}
