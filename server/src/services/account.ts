import { randomUUID } from 'node:crypto';

import { and, eq, gt } from 'drizzle-orm';

import type { Ctx } from '../context';
import { bugReports, usernameHolds, users, type UserRow } from '../db/schema';
import { HttpError, notFound } from '../lib/errors';
import { isUniqueViolation } from '../lib/sql';
import { revokeAppleToken } from './apple-revoke';
import { invalidateStandings } from './leaderboard';
import { deleteCustomer } from './revenuecat';

/** Lowercase letters, digits and underscores, 3–20 long. The app checks the same rule. */
const USERNAME = /^[a-z0-9_]{3,20}$/;

/** Profile pictures are shown at most this big; the app sends 512px squares. */
const AVATAR_SIDE = 512;

export async function setUsername(ctx: Ctx, user: UserRow, username: string): Promise<UserRow> {
  const clean = username.trim().toLowerCase();
  if (!USERNAME.test(clean)) {
    throw new HttpError(400, 'invalid_username', 'Use 3–20 letters, numbers or underscores.');
  }
  if (clean === user.username) return user;
  const now = ctx.clock.now();
  if (user.username && user.usernameChangedAt && now.getTime() - user.usernameChangedAt.getTime() < RENAME_COOLDOWN_MS) {
    throw new HttpError(429, 'username_cooldown', 'You can change your username once every 30 days.');
  }
  // Staff-like names and names someone else gave up recently look taken, so impersonation and
  // invite-link takeovers fail the same way as a clash.
  if (isReserved(clean) || (await heldForSomeoneElse(ctx, clean, user.id, now))) throw usernameTaken();
  try {
    return await ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .update(users)
        .set({ username: clean, usernameChangedAt: user.username ? now : null })
        .where(eq(users.id, user.id))
        .returning();
      if (!row) throw new Error('user vanished');
      if (user.username) await holdUsername(tx, user.username, user.id, now);
      return row;
    }).finally(() => invalidateStandings(ctx));
  } catch (e) {
    if (isUniqueViolation(e)) throw usernameTaken();
    throw e;
  }
}

const usernameTaken = () => new HttpError(409, 'username_taken', 'That username is taken. Try another one.');

/** Renames allowed once per this long. */
const RENAME_COOLDOWN_MS = 30 * 86_400_000;
/** A username someone gave up stays theirs this long. */
const HOLD_MS = 30 * 86_400_000;

/** Names (and name starts) that would let a player pose as the game or its staff. */
const RESERVED_EXACT = new Set(['admin', 'administrator', 'support', 'help', 'helpdesk', 'staff', 'team', 'moderator', 'mod', 'mods', 'official', 'system', 'root', 'security', 'privacy', 'eyes_peeled', 'eyespeeled', 'null', 'undefined', '__proto__', 'constructor', 'prototype']);
const RESERVED_PREFIXES = ['eyespeeled', 'eyes_peeled', 'admin', 'support', 'moderator', 'official', 'staff_'];

export function isReserved(name: string): boolean {
  return RESERVED_EXACT.has(name) || RESERVED_PREFIXES.some((p) => name.startsWith(p));
}

async function heldForSomeoneElse(ctx: Ctx, name: string, userId: string, now: Date): Promise<boolean> {
  const [hold] = await ctx.db
    .select({ userId: usernameHolds.userId })
    .from(usernameHolds)
    .where(and(eq(usernameHolds.username, name), gt(usernameHolds.releasedAt, new Date(now.getTime() - HOLD_MS))));
  return !!hold && hold.userId !== userId;
}

type Tx = Parameters<Parameters<Ctx['db']['transaction']>[0]>[0];

async function holdUsername(db: Ctx['db'] | Tx, name: string, userId: string | null, now: Date): Promise<void> {
  await db
    .insert(usernameHolds)
    .values({ username: name, userId, releasedAt: now })
    .onConflictDoUpdate({ target: usernameHolds.username, set: { userId, releasedAt: now } });
}

/** Store a new profile picture (a JPEG the app already cropped and shrank) and drop the old one. */
export async function setAvatar(ctx: Ctx, user: UserRow, upload: Buffer): Promise<UserRow> {
  // Re-encoded like photos: no metadata, and nothing that isn't a real image is stored.
  const jpeg = await ctx.images.normalize(upload, { maxSide: AVATAR_SIDE });
  const key = `${user.id}/avatar-${randomUUID()}.jpg`;
  await ctx.storage.put(key, jpeg);
  const [row] = await ctx.db.update(users).set({ avatarKey: key }).where(eq(users.id, user.id)).returning();
  if (!row) {
    await ctx.storage.delete(key);
    throw notFound('User not found.');
  }
  if (user.avatarKey) await ctx.storage.delete(user.avatarKey);
  return row;
}

/** Remove the uploaded picture. The app shows their initial instead. */
export async function clearAvatar(ctx: Ctx, userId: string): Promise<UserRow> {
  const [old] = await ctx.db.select({ avatarKey: users.avatarKey }).from(users).where(eq(users.id, userId));
  if (!old) throw notFound('User not found.');
  const [row] = await ctx.db.update(users).set({ avatarKey: null }).where(eq(users.id, userId)).returning();
  if (!row) throw notFound('User not found.');
  if (old.avatarKey) await ctx.storage.delete(old.avatarKey);
  return row;
}

/**
 * Admin: take away an unacceptable username. The app sends a player without a username to pick a new
 * one, with no rename cooldown. Nobody can claim the old name for the hold period: not even its owner.
 */
export async function resetUsername(ctx: Ctx, userId: string): Promise<void> {
  const now = ctx.clock.now();
  await ctx.db.transaction(async (tx) => {
    const [old] = await tx.select({ username: users.username }).from(users).where(eq(users.id, userId)).for('update');
    if (!old) throw notFound('User not found.');
    if (!old.username) return;
    await tx.update(users).set({ username: null, usernameChangedAt: null }).where(eq(users.id, userId));
    await holdUsername(tx, old.username, null, now);
  });
  invalidateStandings(ctx);
}

/**
 * Delete the account and everything it owns. Required by the App Store. Apple accounts also get
 * their Sign in with Apple token revoked, from the fresh authorization code the app sends.
 */
export async function deleteAccount(
  ctx: Ctx,
  user: UserRow,
  opts: { appleAuthorizationCode?: string } = {},
): Promise<void> {
  if (user.provider === 'apple' && opts.appleAuthorizationCode) {
    await revokeAppleToken(ctx.env, opts.appleAuthorizationCode);
  }
  await deleteCustomer(ctx, user);
  // Photos first: if this fails the account is still there, so the player can try again. The other way
  // round, a failure would leave photos on the disk that belong to nobody.
  await ctx.storage.delete(`${user.id}/`);
  // Keep the name out of reach for a while, so invite links to the deleted player can't be taken over.
  if (user.username) await holdUsername(ctx.db, user.username, null, ctx.clock.now());
  // Bug reports stay (without the reporter), but their screenshots are deleted with the folder above.
  await ctx.db.update(bugReports).set({ screenshotKey: null }).where(eq(bugReports.reporterId, user.id));
  // Cascades to submissions, tokens, friendships, requests and blocks.
  await ctx.db.delete(users).where(eq(users.id, user.id));
  invalidateStandings(ctx);
  // Again, for a photo uploaded while the account was being deleted.
  await ctx.storage.delete(`${user.id}/`);
}
