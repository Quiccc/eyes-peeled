import { createHash } from 'node:crypto';

import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

import type { AuthRequest } from '@shared/types';

import type { Ctx } from '../context';
import { usedNonces } from '../db/schema';
import { HttpError } from '../lib/errors';
import { cleanText } from '../lib/validation';

/** Who the provider says signed in. */
export type Identity = {
  provider: 'apple' | 'google' | 'dev';
  sub: string;
  displayName: string | null;
};

const appleKeys = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

const invalid = () => new HttpError(401, 'invalid_token', "We couldn't verify your sign-in. Please try again.");

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * Sign in with Apple replay protection (security-report.md F10). The app makes a random nonce, gives
 * Apple its SHA-256 (Apple copies it into the ID token) and sends us the nonce itself. The token must
 * carry the nonce's hash, and each nonce is accepted once, so neither a token copied on its own nor a
 * whole copied sign-in request can be used again.
 */
export async function checkAppleNonce(ctx: Ctx, payload: JWTPayload, nonce: string | undefined): Promise<void> {
  if (!nonce || typeof payload.nonce !== 'string' || payload.nonce !== sha256(nonce)) throw invalid();
  // Kept until the token expires; after that the token itself is refused.
  const expiresAt = new Date((payload.exp ?? Math.floor(ctx.clock.now().getTime() / 1000) + 600) * 1000);
  const claimed = await ctx.db
    .insert(usedNonces)
    .values({ nonceHash: payload.nonce, expiresAt })
    .onConflictDoNothing()
    .returning({ nonceHash: usedNonces.nonceHash });
  if (!claimed.length) throw invalid();
}

export async function verifyIdentity(ctx: Ctx, req: AuthRequest): Promise<Identity> {
  const { env } = ctx;
  // Dev login: "dev:<name>" signs in as a test user. Never enabled in production (see env.ts).
  if (env.AUTH_DEV_LOGIN && req.idToken.startsWith('dev:')) {
    const name = req.idToken.slice(4).trim().toLowerCase();
    if (!/^[a-z0-9_]{1,20}$/.test(name)) throw new HttpError(400, 'bad_request', 'Dev login names use a-z, 0-9 and _.');
    return { provider: 'dev', sub: name, displayName: name };
  }

  if (req.provider === 'apple') {
    try {
      const { payload } = await jwtVerify(req.idToken, appleKeys, {
        issuer: 'https://appleid.apple.com',
        audience: env.APPLE_BUNDLE_ID,
      });
      if (!payload.sub) throw invalid();
      await checkAppleNonce(ctx, payload, req.nonce ?? undefined);
      // Apple only sends the name on the very first sign-in, via the app.
      return { provider: 'apple', sub: payload.sub, displayName: req.fullName?.trim() || null };
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw invalid();
    }
  }

  if (!env.GOOGLE_WEB_CLIENT_ID) {
    throw new HttpError(500, 'server_error', 'Google sign-in is not configured on the server.');
  }
  try {
    const { payload } = await jwtVerify(req.idToken, googleKeys, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: env.GOOGLE_WEB_CLIENT_ID,
    });
    if (!payload.sub) throw invalid();
    return {
      provider: 'google',
      sub: payload.sub,
      displayName: typeof payload.name === 'string' ? cleanText(payload.name).slice(0, 40) || null : null,
    };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw invalid();
  }
}
