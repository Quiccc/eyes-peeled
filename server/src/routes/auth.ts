import { Router } from 'express';
import { z } from 'zod';

import type { AuthResponse, AuthTokens } from '@shared/types';

import { verifyIdentity } from '../auth/identity';
import { issueTokens, refreshTokenOwner, revokeRefreshTokens, rotateRefreshToken } from '../auth/tokens';
import type { Ctx } from '../context';
import { banned, sessionExpired } from '../lib/errors';
import { zCleanText } from '../lib/validation';
import { toSelf } from '../lib/present';
import { me, requireAuth } from '../middleware/auth';
import { findUser, signInUser } from '../services/users';

const signInBody = z.object({
  provider: z.enum(['apple', 'google']),
  idToken: z.string().min(1).max(8192),
  /** Apple sends the name only the first time; it's free text from the device, so it is cleaned and capped. */
  fullName: zCleanText(40).nullish(),
  /** Apple: the random nonce whose SHA-256 the app gave Apple (see checkAppleNonce). */
  nonce: z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/).nullish(),
});

export function authRoutes(ctx: Ctx) {
  const r = Router();

  r.post('/auth/signin', async (req, res) => {
    const identity = await verifyIdentity(ctx, signInBody.parse(req.body));
    const { user, isNewUser } = await signInUser(ctx, identity);
    res.json({ ...(await issueTokens(ctx, user.id)), user: toSelf(user, ctx.storage), isNewUser } satisfies AuthResponse);
  });

  r.post('/auth/refresh', async (req, res) => {
    const { refreshToken } = z.object({ refreshToken: z.string().min(1).max(200) }).parse(req.body);
    const rotated = await rotateRefreshToken(ctx, refreshToken);
    if (!rotated) {
      // A ban revokes the player's tokens: tell their app why, instead of "session expired".
      const owner = await refreshTokenOwner(ctx, refreshToken);
      if (owner && (await findUser(ctx, owner))?.bannedAt) throw banned();
      throw sessionExpired();
    }
    const user = await findUser(ctx, rotated.userId);
    if (!user) throw sessionExpired();
    if (user.bannedAt) throw banned();
    res.json(rotated.tokens satisfies AuthTokens);
  });

  r.post('/auth/signout', requireAuth(ctx), async (req, res) => {
    // The app sends no body, so this signs out every device. A body with { refreshToken } revokes only that one.
    const { refreshToken } = z.object({ refreshToken: z.string().optional().catch(undefined) }).catch({}).parse(req.body ?? {});
    await revokeRefreshTokens(ctx, me(req).id, refreshToken);
    res.status(204).end();
  });

  return r;
}
