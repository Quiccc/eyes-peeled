import { and, eq, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';

import type { Locale, NotificationPrefs, PushTokenRequest } from '@shared/types';

import type { Ctx } from '../context';
import { jobRuns, notificationPrefs, pushLog, pushTickets, pushTokens, users, type UserRow } from '../db/schema';
import { DEFAULT_LOCALE, matchLocale } from '../i18n/locale';
import { pushText, type PushKind } from '../i18n/push-messages';
import { badRequest } from '../lib/errors';
import { logger } from '../lib/logger';
import { WAVES } from '../domain/waves';
import { DEFAULT_WAVE, dayStart, gameDate } from '../lib/time';
import { resolveDay } from './player-day';
import type { PushMessage, PushTicket } from './push-sender';

/** Push notifications: device tokens, settings, and sending them without spamming anyone. */

const DEFAULT_PREFS: NotificationPrefs = {
  daily: true,
  friendRequests: true,
  leaderboard: true,
  reactions: true,
  streak: true,
  friendActivity: true,
};

/** The setting that switches each kind of push off. Null: a service message about the player's own reports, always sent. */
const PREF_FOR: Record<PushKind, keyof NotificationPrefs | null> = {
  daily: 'daily',
  friend_request: 'friendRequests',
  friend_accepted: 'friendRequests',
  passed: 'leaderboard',
  reaction: 'reactions',
  streak: 'streak',
  friend_done: 'friendActivity',
  monthly: 'leaderboard',
  monthly_won: 'leaderboard',
  report_actioned: null,
  review_accepted: null,
  review_rejected: null,
  review_kept: null,
};

/** Android channels the app creates (mobile/src/features/notifications/register.ts). */
const CHANNEL_FOR: Record<PushKind, string> = {
  daily: 'daily',
  friend_request: 'social',
  friend_accepted: 'social',
  passed: 'social',
  reaction: 'social',
  streak: 'daily',
  friend_done: 'social',
  monthly: 'social',
  monthly_won: 'social',
  report_actioned: 'social',
  review_accepted: 'social',
  review_rejected: 'social',
  review_kept: 'social',
};

/** Rows per insert: Postgres allows at most 65,535 parameters in one statement. */
const INSERT_BATCH = 1000;

const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

const EXPO_TOKEN = /^Expo(nent)?PushToken\[[\w-]{1,200}\]$/;

/** The IANA zone if this runtime knows it, else null (the device's reminders then follow UTC). */
function knownTimeZone(zone: string | undefined): string | null {
  if (!zone) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

// ---- tokens and settings ------------------------------------------------------

export async function registerToken(ctx: Ctx, me: UserRow, req: PushTokenRequest, locale: Locale): Promise<void> {
  if (!EXPO_TOKEN.test(req.token)) throw badRequest('Invalid push token.');
  const row = {
    userId: me.id,
    platform: req.platform,
    locale,
    timeZone: knownTimeZone(req.timeZone),
    updatedAt: ctx.clock.now(),
  };
  // A token already registered to another account stays with it: the app removes a device's token on
  // sign-out, so a token that is still taken was most likely copied, and moving it would let anyone
  // redirect someone else's notifications. Answered the same way, so it doesn't reveal the owner.
  const [owner] = await ctx.db.select({ userId: pushTokens.userId }).from(pushTokens).where(eq(pushTokens.token, req.token));
  if (owner && owner.userId !== me.id) {
    logger.warn({ userId: me.id }, 'push token already belongs to another account; not moved');
    return;
  }
  await ctx.db
    .insert(pushTokens)
    .values({ token: req.token, ...row })
    .onConflictDoUpdate({ target: pushTokens.token, set: row, setWhere: eq(pushTokens.userId, me.id) });
}

export async function removeToken(ctx: Ctx, me: UserRow, token: string): Promise<void> {
  if (!EXPO_TOKEN.test(token)) return; // can't be stored, so there's nothing to remove
  await ctx.db.delete(pushTokens).where(and(eq(pushTokens.token, token), eq(pushTokens.userId, me.id)));
}

export async function getPrefs(ctx: Ctx, userId: string): Promise<NotificationPrefs> {
  const [row] = await ctx.db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, userId));
  if (!row) return { ...DEFAULT_PREFS };
  return {
    daily: row.daily,
    friendRequests: row.friendRequests,
    leaderboard: row.leaderboard,
    reactions: row.reactions,
    streak: row.streak,
    friendActivity: row.friendActivity,
  };
}

export async function updatePrefs(ctx: Ctx, me: UserRow, patch: Partial<NotificationPrefs>): Promise<NotificationPrefs> {
  const next = { ...(await getPrefs(ctx, me.id)), ...patch };
  await ctx.db
    .insert(notificationPrefs)
    .values({ userId: me.id, ...next })
    .onConflictDoUpdate({ target: notificationPrefs.userId, set: next });
  return next;
}

// ---- sending ------------------------------------------------------------------

export type Push = {
  kind: PushKind;
  /** Sent at most once per recipient, kind and key (e.g. `${passerId}:${date}`). */
  key: string;
  params?: Record<string, string>;
  /** App route opened by a tap. */
  url: string;
};

/**
 * Send `push` to each recipient who has it switched on and hasn't had it for this key yet. Banned players
 * get nothing. Never throws: a push is a nice-to-have, so failures are only logged.
 */
export async function notify(ctx: Ctx, recipientIds: string[], push: Push): Promise<void> {
  try {
    const ids = [...new Set(recipientIds)];
    if (!ids.length) return;
    const pref = PREF_FOR[push.kind];
    const recipients = await ctx.db
      .select({ id: users.id })
      .from(users)
      .leftJoin(notificationPrefs, eq(notificationPrefs.userId, users.id))
      .where(
        and(
          inArray(users.id, ids),
          isNull(users.bannedAt),
          pref ? or(isNull(notificationPrefs.userId), eq(notificationPrefs[pref], true)) : undefined,
        ),
      );
    if (!recipients.length) return;
    // Claim the key first, so a retry or a second trigger can't send the same push twice.
    const claimed: { id: string }[] = [];
    for (const batch of chunks(recipients, INSERT_BATCH)) {
      claimed.push(
        ...(await ctx.db
          .insert(pushLog)
          .values(batch.map((r) => ({ recipientId: r.id, kind: push.kind, key: push.key, sentAt: ctx.clock.now() })))
          .onConflictDoNothing()
          .returning({ id: pushLog.recipientId })),
      );
    }
    if (!claimed.length) return;
    const tokens: (typeof pushTokens.$inferSelect)[] = [];
    for (const batch of chunks(claimed, INSERT_BATCH)) {
      tokens.push(...(await ctx.db.select().from(pushTokens).where(inArray(pushTokens.userId, batch.map((c) => c.id)))));
    }
    await sendTo(ctx, tokens, push);
  } catch (err) {
    logger.error({ err, kind: push.kind }, 'push notify failed');
  }
}

/** Start `notify` without waiting for it (request handlers shouldn't wait on Expo). Tests await pushesIdle(). */
export function notifyLater(ctx: Ctx, recipientIds: string[], push: Push): void {
  const job = notify(ctx, recipientIds, push).finally(() => inflight.delete(job));
  inflight.add(job);
}

const inflight = new Set<Promise<void>>();

/** Resolves once every push started with notifyLater has been handed to Expo. */
export async function pushesIdle(): Promise<void> {
  while (inflight.size) await Promise.all([...inflight]);
}

const localeOfToken = (locale: string): Locale => matchLocale(locale) ?? DEFAULT_LOCALE;

async function sendTo(ctx: Ctx, tokens: (typeof pushTokens.$inferSelect)[], push: Push): Promise<void> {
  if (!tokens.length) return;
  const messages: PushMessage[] = tokens.map((t) => ({
    to: t.token,
    ...pushText(push.kind, localeOfToken(t.locale), push.params),
    data: { url: push.url },
    channelId: CHANNEL_FOR[push.kind],
    sound: 'default',
    priority: push.kind === 'daily' ? 'normal' : 'high',
  }));
  await handleTickets(
    ctx,
    messages.map((m) => m.to),
    await ctx.push.send(messages),
  );
}

/** Keep ok tickets for the receipt check; forget devices Expo says are gone. */
async function handleTickets(ctx: Ctx, tokens: string[], tickets: PushTicket[]): Promise<void> {
  const ok: { id: string; token: string; createdAt: Date }[] = [];
  const gone: string[] = [];
  tickets.forEach((t, i) => {
    const token = tokens[i]!;
    if (t.status === 'ok') ok.push({ id: t.id, token, createdAt: ctx.clock.now() });
    else if (t.details?.error === 'DeviceNotRegistered') gone.push(token);
    else logger.warn({ error: t.details?.error, message: t.message }, 'push ticket error');
  });
  for (const batch of chunks(ok, INSERT_BATCH)) await ctx.db.insert(pushTickets).values(batch).onConflictDoNothing();
  for (const batch of chunks(gone, INSERT_BATCH)) await ctx.db.delete(pushTokens).where(inArray(pushTokens.token, batch));
}

// ---- background jobs ------------------------------------------------------------

/** The daily push goes out within this long after the reset; a server that was down longer skips the day. */
const DAILY_WINDOW_MS = 3 * 3_600_000;
/** Expo has receipts ready about 15 minutes after sending, and keeps them for a day. */
const RECEIPT_DELAY_MS = 15 * 60_000;
const RECEIPT_BATCH = 1000;
const KEEP_LOG_MS = 3 * 86_400_000;

/**
 * "New words are live", once per game day of each release wave, to everyone in the wave who wants it. Returns
 * how many devices it went to.
 */
export async function sendDailyPush(ctx: Ctx): Promise<number> {
  const now = ctx.clock.now();
  let devices = 0;
  for (const wave of WAVES) {
    if (now.getTime() - dayStart(now, wave).getTime() > DAILY_WINDOW_MS) continue;
    devices += await sendDailyPushTo(ctx, wave, gameDate(now, wave));
  }
  return devices;
}

async function sendDailyPushTo(ctx: Ctx, wave: number, date: string): Promise<number> {
  // Wave 12 keeps the name the job had before there were waves.
  const name = wave === DEFAULT_WAVE ? 'daily_push' : `daily_push:${wave}`;
  const claimed = await ctx.db
    .insert(jobRuns)
    .values({ name, lastKey: date })
    .onConflictDoUpdate({
      target: jobRuns.name,
      set: { lastKey: date },
      setWhere: lt(jobRuns.lastKey, date),
    })
    .returning();
  if (!claimed.length) return 0;

  const now = ctx.clock.now();
  const rows = await ctx.db
    .select({ token: pushTokens, wave: users.wave, pendingWave: users.pendingWave, pendingFrom: users.pendingFrom })
    .from(pushTokens)
    .innerJoin(users, eq(users.id, pushTokens.userId))
    .leftJoin(notificationPrefs, eq(notificationPrefs.userId, users.id))
    .where(
      and(
        isNull(users.bannedAt),
        isNotNull(users.username),
        or(eq(users.wave, wave), eq(users.pendingWave, wave)),
        or(isNull(notificationPrefs.userId), eq(notificationPrefs.daily, true)),
      ),
    );
  // Players moving between waves get it from the wave whose words they now get.
  const tokens = rows.filter((r) => {
    const day = resolveDay(r, now);
    return day.wave === wave && !day.waiting && day.date === date;
  });
  await sendTo(
    ctx,
    tokens.map((t) => t.token),
    { kind: 'daily', key: date, url: '/' },
  );
  logger.info({ date, wave, devices: tokens.length }, 'daily push sent');
  return tokens.length;
}

/** Check receipts of tickets old enough to have one, and forget devices that no longer exist. */
export async function checkReceipts(ctx: Ctx): Promise<void> {
  const cutoff = new Date(ctx.clock.now().getTime() - RECEIPT_DELAY_MS);
  const due = await ctx.db.select().from(pushTickets).where(lt(pushTickets.createdAt, cutoff)).limit(RECEIPT_BATCH);
  if (!due.length) return;
  const receipts = await ctx.push.receipts(due.map((t) => t.id));
  const gone = due.filter((t) => {
    const r = receipts[t.id];
    return r?.status === 'error' && r.details?.error === 'DeviceNotRegistered';
  });
  if (gone.length) {
    await ctx.db.delete(pushTokens).where(
      inArray(
        pushTokens.token,
        gone.map((t) => t.token),
      ),
    );
  }
  await ctx.db.delete(pushTickets).where(
    inArray(
      pushTickets.id,
      due.map((t) => t.id),
    ),
  );
}

/** Forget sent-push keys and receipts that can't matter any more. */
export async function prunePushLog(ctx: Ctx): Promise<void> {
  const old = new Date(ctx.clock.now().getTime() - KEEP_LOG_MS);
  await ctx.db.delete(pushLog).where(lt(pushLog.sentAt, old));
  // Receipts are gone after a day anyway.
  await ctx.db.delete(pushTickets).where(lt(pushTickets.createdAt, new Date(ctx.clock.now().getTime() - 86_400_000)));
}
