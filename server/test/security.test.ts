import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Daily } from '@shared/types';

import { HttpError } from '../src/lib/errors';
import { sharpNormalizer } from '../src/services/images';
import { removeSubmission } from '../src/services/moderation';
import { jpeg, startTestServer, type TestServer } from './helpers';

/** Regression tests for the findings in security-report.md (F-numbers in each name). */

let t: TestServer;
beforeEach(async () => {
  t = await startTestServer();
});
afterEach(() => t.close());

type Auth = Record<string, string>;
const daily = async (auth: Auth) => (await t.http().get('/daily').set(auth)).body as Daily;
const submit = (auth: Auth, wordId: string, photo = jpeg()) =>
  t.http().post(`/words/${wordId}/submissions`).set(auth).attach('photo', photo, 'photo.jpg');
const filesOf = (userId: string) => {
  const dir = path.join(t.storageDir, userId);
  return existsSync(dir) ? readdirSync(dir) : [];
};

describe('photos (F6, F11, F13)', () => {
  it('F11: deletes photos the verifier could not check, and caps failed checks per day', async () => {
    const a = await t.signIn('alex');
    const word = (await daily(a.auth)).words[0]!;
    t.setVerdict(() => {
      throw new Error('Claude API down');
    });
    for (let i = 0; i < 20; i++) expect((await submit(a.auth, word.id)).body.status).toBe('invalid');
    expect(filesOf(a.id)).toEqual([]);

    const capped = await submit(a.auth, word.id);
    expect(capped.status).toBe(429);
    expect(capped.body.code).toBe('rate_limited');

    // The next game day starts fresh.
    t.setNow('2026-11-15T12:00:01Z');
    t.setVerdict({ detected: true, confidence: 0.9 });
    const tomorrow = (await daily(a.auth)).words[0]!;
    expect((await submit(a.auth, tomorrow.id)).body.status).toBe('valid');
  });

  it('F13: a photo a moderator removed is a duplicate when sent again', async () => {
    const a = await t.signIn('alex');
    const word = (await daily(a.auth)).words[0]!;
    const photo = jpeg('cheat');
    const first = await submit(a.auth, word.id, photo);
    expect(first.body.status).toBe('valid');

    await removeSubmission(t.ctx, first.body.id);

    const again = await submit(a.auth, word.id, photo);
    expect(again.status).toBe(200);
    expect(again.body.status).toBe('invalid');
    expect(again.body.points).toBe(0);
  });
});

describe('sharpNormalizer (F6, F11)', () => {
  const normalizer = sharpNormalizer();

  it('drops EXIF/GPS and shrinks to the longest side', async () => {
    const withGps = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: '#4a7' } })
      .withExif({ IFD0: { Make: 'SecretPhone', Model: 'X1' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '52/1 22/1 0/1' } })
      .jpeg()
      .toBuffer();
    expect(withGps.includes(Buffer.from('SecretPhone'))).toBe(true);

    const out = await normalizer.normalize(withGps, { maxSide: 1280 });
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe('jpeg');
    expect(Math.max(meta.width!, meta.height!)).toBe(1280);
    expect(meta.exif).toBeUndefined();
    expect(out.includes(Buffer.from('SecretPhone'))).toBe(false);
  });

  it('never enlarges small pictures', async () => {
    const small = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#000' } }).jpeg().toBuffer();
    const meta = await sharp(await normalizer.normalize(small, { maxSide: 512 })).metadata();
    expect([meta.width, meta.height]).toEqual([300, 200]);
  });

  it('refuses junk and polyglots that only start like a JPEG', async () => {
    const junk = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(5000, 7)]);
    const polyglot = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('<html><script>alert(1)</script></html>')]);
    for (const bad of [junk, polyglot, Buffer.from('PNG')]) {
      await expect(normalizer.normalize(bad, { maxSide: 1280 })).rejects.toBeInstanceOf(HttpError);
    }
  });
});

describe('input handling (F4, F5, F22, F32, F33)', () => {
  const ADMIN = 'test-admin-token-0123456789abcdef0123';

  it('F32: ids of the wrong shape are 404s, not 500s', async () => {
    const a = await t.signIn('alex');
    for (const bad of ['-'.repeat(36), 'a'.repeat(36)]) {
      expect((await t.http().get(`/submissions/${bad}`).set(a.auth)).status).toBe(404);
      expect((await t.http().get(`/users/${bad}`).set(a.auth)).status).toBe(404);
      expect((await t.http().put(`/submissions/${bad}/reaction`).set(a.auth).send({ kind: 'fire' })).status).toBe(404);
      expect((await t.http().post(`/friends/requests/${bad}/accept`).set(a.auth)).status).toBe(404);
      expect((await t.http().post(`/friends/requests/${bad}/decline`).set(a.auth)).status).toBe(204);
    }
  });

  it('F33: NUL and other control characters never reach the database', async () => {
    const a = await t.signIn('alex');
    expect((await t.http().delete('/me/push-token').set(a.auth).send({ token: '‮\u0000x' })).status).toBe(204);
    const put = await t.http().put('/me/push-token').set(a.auth).send({ token: 'ExponentPushToken[a\u0000b]', platform: 'ios' });
    expect(put.status).toBe(400);
  });

  it('F4: an absurd leaderboard cursor starts from the top instead of failing', async () => {
    const a = await t.signIn('alex');
    for (const c of ['99999999999999999999', '9223372036854775807']) {
      expect((await t.http().get(`/leaderboard?cursor=${c}`).set(a.auth)).status).toBe(200);
    }
  });

  it('F5: an oversized JSON body is a 413', async () => {
    const res = await t
      .http()
      .post('/auth/signin')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ provider: 'google', idToken: 'x', pad: 'x'.repeat(200_000) }));
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('too_large');
  });

  it('F22: impossible dates are a 400 in the admin API', async () => {
    const admin = await startTestServer({ ADMIN_TOKEN: ADMIN });
    try {
      const auth = { Authorization: `Bearer ${ADMIN}` };
      expect((await admin.http().get('/admin/stats?from=2026-02-31&to=2026-03-01').set(auth)).status).toBe(400);
      expect((await admin.http().get('/admin/stats?from=2026-02-27&to=2026-03-01').set(auth)).status).toBe(200);
    } finally {
      await admin.close();
    }
  });
});

describe('Apple name cleanup (F14, F33)', () => {
  it('strips control, bidi and zero-width characters and caps the length', async () => {
    const { zCleanText } = await import('../src/lib/validation');
    const clean = zCleanText(40);
    expect(clean.parse('  Eyes‮ Peeled​ \u0000Support  ')).toBe('Eyes Peeled Support');
    expect(clean.parse('x'.repeat(100))).toHaveLength(40);
  });
});

describe('abuse and privacy (F1, F2, F14, F18, F21)', () => {
  const befriend = async (a: { auth: Auth; id: string }, b: { auth: Auth; id: string }) => {
    await t.http().post('/friends/requests').set(a.auth).send({ userId: b.id });
    await t.http().post('/friends/requests').set(b.auth).send({ userId: a.id });
  };
  const openReports = async () => {
    const { reports } = await import('../src/db/schema');
    return t.ctx.db.select().from(reports);
  };

  it('F2: repeated, invisible and excessive reports are not stored', async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    const c = await t.signIn('cara');
    const word = (await daily(b.auth)).words[0]!;
    const photo = (await submit(b.auth, word.id)).body;

    // A stranger can't report a photo the app never showed them.
    expect((await t.http().post('/reports').set(c.auth).send({ submissionId: photo.id, reason: 'cheating' })).status).toBe(204);
    expect(await openReports()).toHaveLength(0);

    // A friend can, once.
    await befriend(a, b);
    for (let i = 0; i < 5; i++) await t.http().post('/reports').set(a.auth).send({ submissionId: photo.id, reason: 'cheating' });
    expect(await openReports()).toHaveLength(1);

    // Players blocked by the target can't report them.
    await t.http().post('/blocks').set(b.auth).send({ userId: c.id });
    await t.http().post('/reports').set(c.auth).send({ userId: b.id, reason: 'spam' });
    expect(await openReports()).toHaveLength(1);

    // At most 20 a day per reporter.
    const others = await Promise.all(Array.from({ length: 25 }, (_, i) => t.signIn(`target${i}`)));
    for (const o of others) await t.http().post('/reports').set(a.auth).send({ userId: o.id, reason: 'spam' });
    expect(await openReports()).toHaveLength(20);
  });

  it('F14: social actions need a username, and requests are capped per day', async () => {
    const nameless = await t.signIn('nameless', { username: false });
    const b = await t.signIn('bob');
    const res = await t.http().post('/friends/requests').set(nameless.auth).send({ userId: b.id });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('username_required');
    expect(await t.pushes()).toHaveLength(0);

    const a = await t.signIn('alex');
    const targets = await Promise.all(Array.from({ length: 101 }, (_, i) => t.signIn(`p${i}`)));
    const statuses = [];
    for (const p of targets) statuses.push((await t.http().post('/friends/requests').set(a.auth).send({ userId: p.id })).status);
    expect(statuses.slice(0, 100).every((s) => s === 204)).toBe(true);
    expect(statuses[100]).toBe(429);
  });

  it("F18/F21: other players never get someone's real name or the verifier's confidence", async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    // Dev login uses the login name as the real name.
    expect((await t.http().get('/me').set(a.auth)).body.displayName).toBe('alex');
    expect((await t.http().get(`/users/${a.id}`).set(b.auth)).body.user.displayName).toBeNull();
    expect((await t.http().get('/users/search?q=al').set(b.auth)).body[0].user.displayName).toBeNull();

    t.setVerdict({ detected: false, confidence: 0.97 });
    const miss = await submit(a.auth, (await daily(a.auth)).words[0]!.id);
    expect(miss.body.status).toBe('invalid');
    expect(miss.body.confidence).toBeNull();
  });
});

describe('usernames and search (F15, F19)', () => {
  const rename = (auth: Auth, username: string) => t.http().patch('/me').set(auth).send({ username });

  it('F15: staff-like names are taken', async () => {
    const a = await t.signIn('alex', { username: false });
    for (const n of ['admin', 'support', 'eyespeeled', 'eyespeeled_team', 'official_news', '__proto__']) {
      expect((await rename(a.auth, n)).status).toBe(409);
    }
    expect((await rename(a.auth, 'alex')).status).toBe(200);
  });

  it('F15: one rename per 30 days, and a released name stays with its old owner for 30 days', async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    expect((await rename(a.auth, 'alex2')).status).toBe(200);
    expect((await rename(a.auth, 'alex3')).body.code).toBe('username_cooldown');

    // Bob can't take over alex's old name (and the invite links pointing at it)...
    expect((await rename(b.auth, 'alex')).status).toBe(409);
    expect((await t.http().get('/users/by-username/alex').set(b.auth)).status).toBe(404);

    // ...but alex may take it back after the cooldown, and anyone may after the hold.
    // (Test sessions last 30 days, so both sign in again after moving the clock.)
    t.setNow('2026-12-15T18:00:00Z');
    const alex = await t.signIn('alex', { username: false });
    expect((await rename(alex.auth, 'alex')).status).toBe(200);
    const bobLater = await t.signIn('bob', { username: false });
    expect((await rename(bobLater.auth, 'alex2')).status).toBe(409);
    t.setNow('2027-01-15T18:00:00Z');
    const bob = await t.signIn('bob', { username: false });
    expect((await rename(bob.auth, 'alex2')).status).toBe(200);
  });

  it("F15: a deleted player's name is held too", async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bob');
    expect((await t.http().delete('/me').set(a.auth)).status).toBe(204);
    expect((await rename(b.auth, 'alex')).status).toBe(409);
  });

  it('F19: _ is a literal in search, and one-letter searches return nothing', async () => {
    const a = await t.signIn('alex');
    await t.signIn('bob');
    await t.signIn('b_o', { username: 'b_o' });
    const names = async (q: string) => ((await t.http().get(`/users/search?q=${q}`).set(a.auth)).body as { user: { username: string } }[]).map((r) => r.user.username);
    expect(await names('___')).toEqual([]);
    expect(await names('b_')).toEqual(['b_o']);
    expect(await names('b')).toEqual([]);
  });
});

describe('cost and Premium (F3, F8)', () => {
  it('F3: a player can have at most 2 photos waiting for a verdict', async () => {
    const slow = await startTestServer({ VERIFY_SYNC_WAIT_MS: '0' });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    slow.setVerdict(async () => {
      await gate;
      return { detected: true, confidence: 0.9 };
    });
    try {
      const a = await slow.signIn('alex');
      const words = ((await slow.http().get('/daily').set(a.auth)).body as Daily).words;
      const up = (id: string) => slow.http().post(`/words/${id}/submissions`).set(a.auth).attach('photo', jpeg(), 'p.jpg');
      expect((await up(words[0]!.id)).body.status).toBe('pending');
      expect((await up(words[1]!.id)).body.status).toBe('pending');
      const third = await up(words[2]!.id);
      expect(third.status).toBe(429);
    } finally {
      release();
      await slow.close();
    }
  });

  it('F3: the daily photo-check budget is shared by everyone', async () => {
    const tight = await startTestServer({ VERIFY_DAILY_BUDGET: '2' });
    try {
      const a = await tight.signIn('alex');
      const b = await tight.signIn('bob');
      const words = ((await tight.http().get('/daily').set(a.auth)).body as Daily).words;
      const up = (auth: Auth, id: string) => tight.http().post(`/words/${id}/submissions`).set(auth).attach('photo', jpeg(), 'p.jpg');
      expect((await up(a.auth, words[0]!.id)).status).toBe(200);
      expect((await up(a.auth, words[1]!.id)).status).toBe(200);
      expect((await up(b.auth, words[0]!.id)).status).toBe(429);
      // The budget counts the last 24 hours.
      tight.setNow('2026-11-15T18:00:01Z');
      const tomorrow = ((await tight.http().get('/daily').set(b.auth)).body as Daily).words;
      expect((await up(b.auth, tomorrow[0]!.id)).status).toBe(200);
    } finally {
      await tight.close();
    }
  });

  it('F8: a purchase webhook only grants Premium that RevenueCat confirms', async () => {
    const HOOK = 'webhook-secret-webhook-secret-123456';
    const rc = await startTestServer({ REVENUECAT_WEBHOOK_AUTH: HOOK, REVENUECAT_SECRET_KEY: 'sk_test' });
    vi.stubGlobal('fetch', async () => Response.json({ subscriber: { entitlements: {} } }));
    try {
      const b = await rc.signIn('bob');
      const res = await rc
        .http()
        .post('/webhooks/revenuecat')
        .set('Authorization', HOOK)
        .send({ event: { type: 'INITIAL_PURCHASE', app_user_id: b.id } });
      expect(res.status).toBe(200);
      expect((await rc.http().get('/me').set(b.auth)).body.isPremium).toBe(false);
    } finally {
      vi.unstubAllGlobals();
      await rc.close();
    }
  });
});

describe('bans (F20)', () => {
  it("a ban voids the player's photos still waiting for a verdict", async () => {
    const slow = await startTestServer({ VERIFY_SYNC_WAIT_MS: '0' });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    slow.setVerdict(async () => {
      await gate;
      return { detected: true, confidence: 0.9 };
    });
    try {
      const a = await slow.signIn('alex');
      const word = ((await slow.http().get('/daily').set(a.auth)).body as Daily).words[0]!;
      const sub = (await slow.http().post(`/words/${word.id}/submissions`).set(a.auth).attach('photo', jpeg(), 'p.jpg')).body;
      expect(sub.status).toBe('pending');
      const { banUser } = await import('../src/services/moderation');
      await banUser(slow.ctx, a.id);
      release();
      await slow.ctx.queue.idle();
      const { submissions } = await import('../src/db/schema');
      const [row] = await slow.ctx.db.select().from(submissions);
      expect(row!.status).toBe('removed');
      expect(row!.points).toBe(0);
    } finally {
      release();
      await slow.close();
    }
  });
});
