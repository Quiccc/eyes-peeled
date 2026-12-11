import { createHash, randomBytes } from 'node:crypto';

import { and, eq, gt, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { jwtVerify, SignJWT } from 'jose';

import type { Ctx } from '../context';
import { refreshTokens, usedNonces } from '../db/schema';

const REFRESH_TTL_MS = 60 * 86_400_000;

const key = (secret: string) => new TextEncoder().encode(secret);
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Our access tokens name who made them and for whom, so a token signed with JWT_SECRET for anything else is refused. */
const ISSUER = 'eyespeeled-api';
const AUDIENCE = 'eyespeeled-app';

async function signAccessToken(ctx: Ctx, userId: string): Promise<string> {
  const now = Math.floor(ctx.clock.now().getTime() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + ctx.env.ACCESS_TOKEN_TTL_SEC)
    .sign(key(ctx.env.JWT_SECRET));
}

/** The user id in a valid access token, or null. */
export async function verifyAccessToken(ctx: Ctx, token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, key(ctx.env.JWT_SECRET), {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
      currentDate: ctx.clock.now(),
    });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

/** A new opaque refresh token. Only its hash is stored. A sign-in starts a new family; a rotation stays in it. */
async function issueRefreshToken(ctx: Ctx, userId: string, familyId?: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await ctx.db.insert(refreshTokens).values({
    userId,
    tokenHash: hash(token),
    ...(familyId && { familyId }),
    expiresAt: new Date(ctx.clock.now().getTime() + REFRESH_TTL_MS),
  });
  return token;
}

export async function issueTokens(ctx: Ctx, userId: string, familyId?: string) {
  return {
    accessToken: await signAccessToken(ctx, userId),
    refreshToken: await issueRefreshToken(ctx, userId, familyId),
  };
}

/**
 * Swap a valid refresh token for a new pair (the old one is revoked). null when invalid. A token that
 * was already rotated is being used a second time, which means it was copied: the whole family (that
 * sign-in on every device it reached) is revoked, so a thief can't keep the session.
 */
export async function rotateRefreshToken(ctx: Ctx, token: string) {
  const now = ctx.clock.now();
  const [row] = await ctx.db
    .update(refreshTokens)
    .set({ revokedAt: now })
    .where(
      and(eq(refreshTokens.tokenHash, hash(token)), isNull(refreshTokens.revokedAt), gt(refreshTokens.expiresAt, now)),
    )
    .returning();
  if (!row) {
    const [reused] = await ctx.db
      .select({ familyId: refreshTokens.familyId })
      .from(refreshTokens)
      .where(and(eq(refreshTokens.tokenHash, hash(token)), isNotNull(refreshTokens.revokedAt)));
    if (reused) {
      await ctx.db
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(and(eq(refreshTokens.familyId, reused.familyId), isNull(refreshTokens.revokedAt)));
    }
    return null;
  }
  return { userId: row.userId, tokens: await issueTokens(ctx, row.userId, row.familyId) };
}

/** Forget refresh tokens that can't be used any more: expired, or revoked over a week ago (kept that long to catch reuse). */
export async function pruneRefreshTokens(ctx: Ctx): Promise<void> {
  const now = ctx.clock.now();
  await ctx.db
    .delete(refreshTokens)
    .where(or(lt(refreshTokens.expiresAt, now), lt(refreshTokens.revokedAt, new Date(now.getTime() - 7 * 86_400_000))));
}

/** Forget Sign in with Apple nonces whose tokens have expired (see checkAppleNonce). */
export async function pruneUsedNonces(ctx: Ctx): Promise<void> {
  await ctx.db.delete(usedNonces).where(lt(usedNonces.expiresAt, ctx.clock.now()));
}

/** Whose refresh token this is, used or not: so a refresh can say "banned" after a ban revoked it. */
export async function refreshTokenOwner(ctx: Ctx, token: string): Promise<string | null> {
  const [row] = await ctx.db
    .select({ userId: refreshTokens.userId })
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, hash(token)));
  return row?.userId ?? null;
}

/** Revoke one refresh token, or all of a user's tokens when none is given. */
export async function revokeRefreshTokens(ctx: Ctx, userId: string, token?: string) {
  const now = ctx.clock.now();
  await ctx.db
    .update(refreshTokens)
    .set({ revokedAt: now })
    .where(
      and(
        eq(refreshTokens.userId, userId),
        isNull(refreshTokens.revokedAt),
        token ? eq(refreshTokens.tokenHash, hash(token)) : undefined,
      ),
    );
}
