import { createHash } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { SignJWT } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Daily, Leaderboard } from '@shared/types';

import { checkAppleNonce } from '../src/auth/identity';
import { adminActions, users } from '../src/db/schema';
import { HttpError } from '../src/lib/errors';
import { matchTotp, totpCode, totpStep } from '../src/lib/totp';
import { jpeg, startTestServer, type TestServer } from './helpers';

/** Regression tests for the findings left open after the first fix round (security-report.md). */

let t: TestServer;
afterEach(async () => {
  vi.unstubAllGlobals();
  // Each server is closed once, even when the next test doesn't start one.
  await (t as TestServer | undefined)?.close();
  t = undefined as unknown as TestServer;
});

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
type Auth = Record<string, string>;
const daily = async (auth: Auth) => (await t.http().get('/daily').set(auth)).body as Daily;
const find = (auth: Auth, wordId: string) =>
  t.http().post(`/words/${wordId}/submissions`).set(auth).attach('photo', jpeg(), 'p.jpg');
const board = async (auth: Auth) =>
  (await t.http().get('/leaderboard').query({ scope: 'global' }).set(auth)).body as Leaderboard;

describe('F10: Sign in with Apple nonce', () => {
  const nonce = 'a'.repeat(64);
  const payload = (n: string | undefined, exp = 2_000_000_000) => ({ sub: 'apple-sub', nonce: n, exp });
  const rejects = (p: Promise<void>) => expect(p).rejects.toBeInstanceOf(HttpError);

  it('needs the hash of the nonce the app sent, and accepts each nonce once', async () => {
    t = await startTestServer();
    await rejects(checkAppleNonce(t.ctx, payload(sha256(nonce)), undefined));
    await rejects(checkAppleNonce(t.ctx, payload(undefined), nonce));
    await rejects(checkAppleNonce(t.ctx, payload(nonce), nonce)); // the raw nonce, not its hash
    await rejects(checkAppleNonce(t.ctx, payload(sha256('b'.repeat(64))), nonce));

    await expect(checkAppleNonce(t.ctx, payload(sha256(nonce)), nonce)).resolves.toBeUndefined();
    // The same sign-in sent again (a replay) is refused.
    await rejects(checkAppleNonce(t.ctx, payload(sha256(nonce)), nonce));
  });

  it('refuses an Apple sign-in without a nonce before looking at the token', async () => {
    t = await startTestServer();
    const res = await t.http().post('/auth/signin').send({ provider: 'apple', idToken: 'x.y.z', nonce: 'short' });
    expect(res.status).toBe(400);
  });
});

describe('F10: access tokens name their issuer and audience', () => {
  it('refuses a token signed with JWT_SECRET for anything else', async () => {
    t = await startTestServer();
    const a = await t.signIn('alex');
    expect((await t.http().get('/me').set(a.auth)).status).toBe(200);

    const secret = new TextEncoder().encode(t.ctx.env.JWT_SECRET);
    const now = Math.floor(t.ctx.clock.now().getTime() / 1000);
    const foreign = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(a.id)
      .setIssuedAt(now)
      .setExpirationTime(now + 600)
      .sign(secret);
    expect((await t.http().get('/me').set({ Authorization: `Bearer ${foreign}` })).status).toBe(401);
  });
});

describe('F35: RevenueCat customer ids are private', () => {
  it('only the player sees their billing id, and it is not their user id', async () => {
    t = await startTestServer();
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    const me = (await t.http().get('/me').set(a.auth)).body;
    expect(me.billingId).toMatch(/^[0-9a-f-]{36}$/);
    expect(me.billingId).not.toBe(a.id);

    const seen = JSON.stringify([
      (await t.http().get(`/users/${a.id}`).set(b.auth)).body,
      (await t.http().get('/users/search').query({ q: 'alex' }).set(b.auth)).body,
      (await t.http().get('/users/by-username/alex').set(b.auth)).body,
    ]);
    expect(seen).toContain(a.id);
    expect(seen).not.toContain(me.billingId);
    expect(seen).not.toContain('billingId');
  });

  it('the webhook and sync use the billing id; a purchase under the old user id still counts for a buyer', async () => {
    t = await startTestServer({ REVENUECAT_WEBHOOK_AUTH: 'Bearer hook', REVENUECAT_SECRET_KEY: 'sk_test' });
    const owners = new Set<string>();
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const id = decodeURIComponent(url.split('/subscribers/')[1]!);
      asked.push(id);
      return Response.json({ subscriber: { entitlements: owners.has(id) ? { premium: { expires_date: null } } : {} } });
    });
    const a = await t.signIn('alex');
    const billingId = (await t.http().get('/me').set(a.auth)).body.billingId as string;
    const hook = (event: object) => t.http().post('/webhooks/revenuecat').set('Authorization', 'Bearer hook').send({ event });
    const premium = async () => (await t.http().get('/me').set(a.auth)).body.isPremium as boolean;

    // Not a buyer: only the billing id is asked about, so no customer is made under the public id.
    asked.length = 0;
    await t.http().post('/me/purchases/sync').set(a.auth);
    expect(asked).toEqual([billingId]);

    owners.add(billingId);
    await hook({ type: 'INITIAL_PURCHASE', app_user_id: billingId });
    expect(await premium()).toBe(true);

    // Bought before billing ids (customer = user id): a sync keeps Premium.
    owners.clear();
    owners.add(a.id);
    expect((await t.http().post('/me/purchases/sync').set(a.auth)).body.isPremium).toBe(true);
    // ...and a refund sent under the old id still takes it away.
    owners.clear();
    await hook({ type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT', app_user_id: a.id });
    expect(await premium()).toBe(false);
  });
});

describe('F26: admin sign-in with an authenticator code', () => {
  const TOKEN = 'admin-token-admin-token-admin-token-1234';
  const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
  const signInAdmin = (body: object) => t.http().post('/admin/session').send(body);

  it('makes RFC 6238 codes', () => {
    // RFC 6238 appendix B, SHA-1, T = 59 s; the last 6 of the 8 digits.
    const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // base32 of "12345678901234567890"
    expect(totpCode(rfcSecret, 1)).toBe('287082');
    expect(totpCode(rfcSecret, totpStep(new Date(1_111_111_109_000)))).toBe('081804');
    expect(matchTotp(rfcSecret, '287082', new Date(59_000))).toBe(1);
    expect(matchTotp(rfcSecret, '287082', new Date(59_000 + 120_000))).toBeNull();
  });

  it('needs token + current code; a code works once; sessions end on sign-out', async () => {
    t = await startTestServer({ ADMIN_TOKEN: TOKEN, ADMIN_TOTP_SECRET: SECRET });
    // With an authenticator set up, the bare token no longer opens the admin API.
    expect((await t.http().get('/admin/check').set('Authorization', `Bearer ${TOKEN}`)).status).toBe(404);

    const code = totpCode(SECRET, totpStep(t.ctx.clock.now()));
    const wrongCode = code === '000000' ? '111111' : '000000';
    expect((await signInAdmin({ token: TOKEN })).status).toBe(404);
    expect((await signInAdmin({ token: TOKEN, code: wrongCode })).status).toBe(404);
    expect((await signInAdmin({ token: 'nope', code })).status).toBe(404);

    const ok = await signInAdmin({ token: TOKEN, code });
    expect(ok.status).toBe(200);
    // The same code can't start a second session.
    expect((await signInAdmin({ token: TOKEN, code })).status).toBe(404);

    const session = { Authorization: `Bearer ${ok.body.sessionToken as string}` };
    expect((await t.http().get('/admin/check').set(session)).status).toBe(204);

    // Changes are logged with their session.
    const a = await t.signIn('alex');
    expect((await t.http().post(`/admin/users/${a.id}/ban`).set(session)).status).toBe(204);
    const [logged] = await t.ctx.db.select().from(adminActions).where(eq(adminActions.path, `/admin/users/${a.id}/ban`));
    expect(logged).toMatchObject({ method: 'POST', status: 204 });
    expect(logged!.sessionId).not.toBeNull();

    expect((await t.http().post('/admin/session/end').set(session)).status).toBe(204);
    expect((await t.http().get('/admin/check').set(session)).status).toBe(404);
  });

  it('sessions expire after 12 hours', async () => {
    t = await startTestServer({ ADMIN_TOKEN: TOKEN });
    const ok = await signInAdmin({ token: TOKEN });
    const session = { Authorization: `Bearer ${ok.body.sessionToken as string}` };
    expect((await t.http().get('/admin/check').set(session)).status).toBe(204);
    t.setNow('2026-11-15T07:00:00Z');
    expect((await t.http().get('/admin/check').set(session)).status).toBe(404);
  });

  it('refuses to start with a secret that is not base32', async () => {
    t = await startTestServer();
    await expect(startTestServer({ ADMIN_TOTP_SECRET: 'not-base32!' })).rejects.toThrow(/ADMIN_TOTP_SECRET/);
  });
});

describe('F23: cached global standings stay correct', () => {
  it('a new find, a block and a ban all show up at once', async () => {
    t = await startTestServer({ ADMIN_TOKEN: 'admin-token-admin-token-admin-token-1234' });
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    const c = await t.signIn('cleo');
    const [easy, medium] = (await daily(a.auth)).words;

    await find(a.auth, easy!.id);
    expect((await board(c.auth)).entries.map((e) => e.user.username)).toEqual(['alex']);

    // Cached now; bob's find must still appear right away.
    await find(b.auth, easy!.id);
    await find(b.auth, medium!.id);
    expect((await board(c.auth)).entries.map((e) => e.user.username)).toEqual(['bob', 'alex']);

    // Blocks are per viewer: cleo no longer sees bob, and alex moves up to 1st for her only.
    await t.http().post('/blocks').set(c.auth).send({ userId: b.id });
    expect((await board(c.auth)).entries.map((e) => [e.user.username, e.rank])).toEqual([['alex', 1]]);
    expect((await t.http().get(`/users/${a.id}`).set(c.auth)).body.monthRank).toBe(1);
    expect((await t.http().get(`/users/${a.id}`).set(a.auth)).body.monthRank).toBe(2);

    // A ban drops the player from everyone's board.
    await t.ctx.db.update(users).set({ bannedAt: null }).where(eq(users.id, b.id));
    const admin = { Authorization: 'Bearer admin-token-admin-token-admin-token-1234' };
    await t.http().post(`/admin/users/${b.id}/ban`).set(admin);
    expect((await board(a.auth)).entries.map((e) => e.user.username)).toEqual(['alex']);
  });
});
