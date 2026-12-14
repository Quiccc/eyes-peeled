import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import type { Daily, FeedItem, Leaderboard, MyReports, Submission, UserProfile } from '@shared/types';

import type { AdminReportCounts, AdminReportGroup } from '../src/dto/admin';
import { rowsOf } from '../src/lib/sql';
import { ALERT_EVERY_MS, REMIND_AFTER_MS, sendReportAlerts } from '../src/services/report-alerts';
import { jpeg, startTestServer, type TestServer } from './helpers';

/** The report queue, auto-hide, wrong-result review, report pushes, alert emails and input safety. */

let t: TestServer;
afterEach(async () => {
  await (t as TestServer | undefined)?.close();
  t = undefined as unknown as TestServer;
});

const ADMIN = { Authorization: 'Bearer test-admin-token' };
const MAIL = { SMTP_URL: 'smtp://mail.test:25', MAIL_FROM: 'alerts@test.local', REPORT_ALERT_TO: 'admin@test.local' };
const start = (env: Record<string, string> = {}) => startTestServer({ ADMIN_TOKEN: 'test-admin-token', ...env }).then((s) => (t = s));

type Player = Awaited<ReturnType<TestServer['signIn']>>;
const token = (name: string) => `ExponentPushToken[${name}]`;

/** Sign in with a registered device, so pushes to this player can be checked. */
async function player(name: string) {
  const p = await t.signIn(name);
  await t.http().put('/me/push-token').set(p.auth).send({ token: token(name), platform: 'android' });
  return p;
}

async function befriend(a: Player, b: Player) {
  await t.http().post('/friends/requests').set(a.auth).send({ userId: b.id });
  await t.http().post('/friends/requests').set(b.auth).send({ userId: a.id });
}

async function snap(p: Player, index = 0) {
  const words = ((await t.http().get('/daily').set(p.auth)).body as Daily).words;
  const res = await t.http().post(`/words/${words[index]!.id}/submissions`).set(p.auth).attach('photo', jpeg(), 'p.jpg');
  return res.body as { id: string; status: string };
}

const report = (p: Player, body: object) => t.http().post('/reports').set(p.auth).send(body);
const queue = async (query = '') => (await t.http().get(`/admin/reports${query}`).set(ADMIN)).body as AdminReportGroup[];
const feed = async (p: Player) => (await t.http().get('/feed/today').set(p.auth)).body as FeedItem[];
/** Today's finds on the player's own profile (the friends feed never shows your own). */
const myFinds = async (p: Player) => ((await t.http().get('/me/profile').set(p.auth)).body as UserProfile).today;
const points = async (p: Player) =>
  ((await t.http().get('/leaderboard').query({ scope: 'global' }).set(p.auth)).body as Leaderboard).me?.points ?? 0;
const pushesTo = async (name: string) => (await t.pushes()).filter((m) => m.to === token(name));

/** bob has a valid find; alex, cara and dan are his friends. */
async function bobAndFriends() {
  const [bob, alex, cara, dan] = [await player('bob'), await player('alex'), await player('cara'), await player('dan')];
  for (const f of [alex, cara, dan]) await befriend(bob, f);
  const photo = await snap(bob);
  expect(photo.status).toBe('valid');
  return { bob, alex, cara, dan, photo };
}

describe('the admin queue', () => {
  it('groups reports by photo and by player, newest first, with the target’s record', async () => {
    await start();
    const { bob, alex, cara, photo } = await bobAndFriends();
    await report(alex, { submissionId: photo.id, reason: 'inappropriate', note: 'not ok' });
    t.setNow('2026-11-14T18:05:00Z');
    await report(cara, { submissionId: photo.id, reason: 'cheating' });
    t.setNow('2026-11-14T18:10:00Z');
    await report(alex, { userId: bob.id, reason: 'offensive_name' });

    const groups = await queue();
    expect(groups.map((g) => g.key)).toEqual([`u:${bob.id}`, `s:${photo.id}`]);
    const photoGroup = groups[1]!;
    expect(photoGroup).toMatchObject({ reporterCount: 2, submission: { id: photo.id, status: 'valid', hiddenAt: null }, target: { id: bob.id } });
    expect(photoGroup.reports.map((r) => [r.reason, r.reporter, r.note])).toEqual([
      ['cheating', 'cara', null],
      ['inappropriate', 'alex', 'not ok'],
    ]);
    expect(photoGroup.history).toEqual({ reports: 3, removedPhotos: 0 });

    // The reason filter picks groups; each card still shows all its reports.
    const filtered = await queue('?reason=cheating');
    expect(filtered.map((g) => g.key)).toEqual([`s:${photo.id}`]);
    expect(filtered[0]!.reports).toHaveLength(2);

    // Paging continues before the last group's newest report.
    expect((await queue(`?before=${encodeURIComponent(groups[0]!.lastAt)}`)).map((g) => g.key)).toEqual([`s:${photo.id}`]);
  });

  it('removing a photo closes its reports and thanks each reporter once', async () => {
    await start();
    const { alex, cara, photo } = await bobAndFriends();
    await report(alex, { submissionId: photo.id, reason: 'inappropriate' });
    await report(cara, { submissionId: photo.id, reason: 'inappropriate' });

    expect((await t.http().post(`/admin/submissions/${photo.id}/remove`).set(ADMIN)).status).toBe(204);
    expect(await queue()).toEqual([]);
    expect((await queue('?status=actioned'))[0]!.reports).toHaveLength(2);
    expect((await pushesTo('alex')).filter((m) => m.title === 'Thanks for your report')).toHaveLength(1);
    expect((await pushesTo('cara')).filter((m) => m.title === 'Thanks for your report')).toHaveLength(1);
    // The photo's owner hears nothing about it.
    expect((await pushesTo('bob')).some((m) => m.title === 'Thanks for your report')).toBe(false);
  });

  it('dismissing a group sends no thanks', async () => {
    await start();
    const { alex, photo } = await bobAndFriends();
    await report(alex, { submissionId: photo.id, reason: 'spam' });
    const res = await t.http().post('/admin/report-groups/close').set(ADMIN).send({ submissionId: photo.id, outcome: 'dismissed' });
    expect(res.status).toBe(204);
    expect(await queue('?status=dismissed')).toHaveLength(1);
    expect((await pushesTo('alex')).some((m) => m.title === 'Thanks for your report')).toBe(false);
  });
});

describe('reports whose target is gone', () => {
  it('lists them on one card that can be closed, instead of breaking the queue', async () => {
    await start();
    const { alex, cara, photo } = await bobAndFriends();
    await report(alex, { submissionId: photo.id, reason: 'cheating' });
    const dan = await t.signIn('dan');
    await report(cara, { userId: dan.id, reason: 'spam' });
    // The photo's owner and the reported player delete their accounts.
    await t.ctx.db.execute(sql`delete from users where username in ('bob', 'dan')`);

    const groups = await queue();
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ key: 'deleted', submission: null, target: null, reporterCount: 2 });
    expect(groups[0]!.reports).toHaveLength(2);

    const res = await t.http().post('/admin/report-groups/close').set(ADMIN).send({ deleted: true, outcome: 'dismissed' });
    expect(res.status).toBe(204);
    expect(await queue()).toEqual([]);
  });
});

describe('auto-hide', () => {
  it('hides a photo from friends after 3 different players report it, until an admin shows it again', async () => {
    await start();
    const { bob, alex, cara, dan, photo } = await bobAndFriends();
    await report(alex, { submissionId: photo.id, reason: 'inappropriate' });
    // A repeat from the same player isn't stored, so it can't count twice.
    await report(alex, { submissionId: photo.id, reason: 'spam' });
    await report(cara, { submissionId: photo.id, reason: 'inappropriate' });
    expect((await feed(dan)).map((f) => f.submissionId)).toContain(photo.id);

    await report(dan, { submissionId: photo.id, reason: 'inappropriate' });
    expect((await feed(dan)).map((f) => f.submissionId)).not.toContain(photo.id);
    expect((await feed(alex)).map((f) => f.submissionId)).not.toContain(photo.id);
    // bob still sees his own photo, and keeps its points until an admin decides.
    expect((await myFinds(bob)).map((f) => f.submissionId)).toContain(photo.id);
    expect(await points(bob)).toBeGreaterThan(0);
    expect((await queue())[0]!.submission!.hiddenAt).not.toBeNull();

    expect((await t.http().post(`/admin/submissions/${photo.id}/unhide`).set(ADMIN)).status).toBe(204);
    expect((await feed(dan)).map((f) => f.submissionId)).toContain(photo.id);
    expect(await queue()).toEqual([]);
    expect(await queue('?status=dismissed')).toHaveLength(1);
  });

  it('wrong-result reports never hide a photo', async () => {
    await start();
    const { bob, alex, photo } = await bobAndFriends();
    await report(bob, { submissionId: photo.id, reason: 'wrong_result' });
    await report(alex, { submissionId: photo.id, reason: 'inappropriate' });
    expect((await feed(alex)).map((f) => f.submissionId)).toContain(photo.id);
  });
});

describe('wrong-result review', () => {
  it('accepts a rejected photo with its points, and tells the owner', async () => {
    await start();
    const bob = await player('bob');
    t.setVerdict({ detected: false, confidence: 0.2 });
    const photo = await snap(bob);
    expect(photo.status).toBe('invalid');
    expect((await report(bob, { submissionId: photo.id, reason: 'wrong_result', note: 'it is right there' })).status).toBe(204);
    expect(await points(bob)).toBe(0);

    const review = (decision: string) => t.http().post(`/admin/submissions/${photo.id}/review`).set(ADMIN).send({ decision });
    expect((await review('accept')).status).toBe(204);
    expect(await points(bob)).toBeGreaterThan(0);
    expect((await queue('?status=actioned'))[0]!.reports[0]).toMatchObject({ reason: 'wrong_result', review: 'accept' });
    expect((await pushesTo('bob')).map((m) => m.title)).toContain('Your photo counts! 🎉');
    // Accepting twice is a conflict, not a second set of points.
    expect((await review('accept')).status).toBe(409);
  });

  it('refuses to accept when the player already found the word another way', async () => {
    await start();
    const bob = await player('bob');
    t.setVerdict({ detected: false, confidence: 0.2 });
    const first = await snap(bob);
    t.setVerdict({ detected: true, confidence: 0.9 });
    expect((await snap(bob)).status).toBe('valid');
    const res = await t.http().post(`/admin/submissions/${first.id}/review`).set(ADMIN).send({ decision: 'accept' });
    expect(res.status).toBe(409);
  });

  it('rejects an accepted photo: its points go and the owner hears why', async () => {
    await start();
    const { bob, alex, photo } = await bobAndFriends();
    await report(bob, { submissionId: photo.id, reason: 'wrong_result' });
    expect(await points(bob)).toBeGreaterThan(0);

    expect((await t.http().post(`/admin/submissions/${photo.id}/review`).set(ADMIN).send({ decision: 'reject' })).status).toBe(204);
    expect(await points(bob)).toBe(0);
    expect((await feed(alex)).map((f) => f.submissionId)).not.toContain(photo.id);
    const mine = (await t.http().get(`/submissions/${photo.id}`).set(bob.auth)).body as Submission;
    expect(mine).toMatchObject({ status: 'invalid' });
    expect(mine.message).toContain('checked this photo again');
    expect((await pushesTo('bob')).map((m) => m.title)).toContain('We checked your photo');
  });

  it('keep leaves the verdict and dismisses the report', async () => {
    await start();
    const { bob, photo } = await bobAndFriends();
    await report(bob, { submissionId: photo.id, reason: 'wrong_result' });
    const before = await points(bob);
    expect((await t.http().post(`/admin/submissions/${photo.id}/review`).set(ADMIN).send({ decision: 'keep' })).status).toBe(204);
    expect(await points(bob)).toBe(before);
    expect((await queue('?status=dismissed'))[0]!.reports[0]!.review).toBe('keep');
    expect((await pushesTo('bob')).map((m) => m.body)).toContain('We looked at the photo you reported: the result stays as it was.');
  });

  it('only the owner can dispute a result', async () => {
    await start();
    const { alex, photo } = await bobAndFriends();
    expect((await report(alex, { submissionId: photo.id, reason: 'wrong_result' })).status).toBe(204);
    expect(await queue()).toEqual([]);
  });
});

describe('report input safety', () => {
  it('stores SQL and HTML in a note as plain text, and the tables survive', async () => {
    await start();
    const { bob, alex, cara } = await bobAndFriends();
    const drop = "'); DROP TABLE reports;--";
    const html = '<img src=x onerror=alert(1)><script>alert(1)</script>';
    expect((await report(alex, { userId: bob.id, reason: 'other', note: drop })).status).toBe(204);
    expect((await report(cara, { userId: bob.id, reason: 'other', note: `' OR '1'='1` })).status).toBe(204);
    const dan = await t.signIn('dan');
    expect((await report(dan, { userId: bob.id, reason: 'spam', note: html })).status).toBe(204);

    const notes = (await queue())[0]!.reports.map((r) => r.note);
    expect(notes).toEqual(expect.arrayContaining([drop, `' OR '1'='1`, html]));
    const tables = rowsOf<{ n: number }>(await t.ctx.db.execute(sql`select count(*)::int as n from reports`));
    expect(tables[0]!.n).toBe(3);
  });

  it('cleans notes: control and bidi characters go, line breaks become spaces, 500 characters at most', async () => {
    await start();
    const { bob, alex, cara, dan } = await bobAndFriends();
    await report(alex, { userId: bob.id, reason: 'other', note: 'line one\nline\u0000 two‮ evil​' });
    expect((await queue())[0]!.reports[0]!.note).toBe('line one line two evil');

    expect((await report(cara, { userId: bob.id, reason: 'other', note: 'x'.repeat(501) })).status).toBe(400);
    expect((await report(cara, { userId: bob.id, reason: 'other', note: 'x'.repeat(500) })).status).toBe(204);
    // Only whitespace is no note at all.
    await report(dan, { userId: bob.id, reason: 'other', note: '   \n ' });
    expect((await queue())[0]!.reports.find((r) => r.reporter === 'dan')!.note).toBeNull();
    // A note that isn't a string is refused.
    expect((await report(dan, { userId: bob.id, reason: 'other', note: { $gt: '' } })).status).toBe(400);
  });

  it('refuses bad admin parameters before touching the database', async () => {
    await start();
    for (const q of ['?reason=foo', '?status=resolved', `?before=${encodeURIComponent("1;drop table reports")}`, '?status=open%27--']) {
      expect((await t.http().get(`/admin/reports${q}`).set(ADMIN)).status).toBe(400);
    }
    const close = (body: object) => t.http().post('/admin/report-groups/close').set(ADMIN).send(body);
    expect((await close({ submissionId: "1' or '1'='1", outcome: 'dismissed' })).status).toBe(400);
    expect((await close({ userId: crypto.randomUUID(), outcome: 'deleted' })).status).toBe(400);
    expect((await close({ userId: crypto.randomUUID(), submissionId: crypto.randomUUID(), outcome: 'dismissed' })).status).toBe(400);
    const review = await t.http().post(`/admin/submissions/${crypto.randomUUID()}/review`).set(ADMIN).send({ decision: 'approve' });
    expect(review.status).toBe(400);
  });

  it('reasons about a player need the player, not a photo', async () => {
    await start();
    const { alex, photo } = await bobAndFriends();
    expect((await report(alex, { submissionId: photo.id, reason: 'offensive_name' })).status).toBe(400);
  });

  it('only a friend can report a player for cheating; anyone who sees them can report their name', async () => {
    await start();
    const { bob, alex } = await bobAndFriends();
    const stranger = await player('erin');
    const count = async () =>
      rowsOf<{ n: number }>(await t.ctx.db.execute(sql`select count(*)::int as n from reports where reason = 'cheating'`))[0]!.n;

    expect((await report(stranger, { userId: bob.id, reason: 'cheating' })).status).toBe(204);
    expect(await count()).toBe(0);
    expect((await report(stranger, { userId: bob.id, reason: 'offensive_name' })).status).toBe(204);
    expect((await report(alex, { userId: bob.id, reason: 'cheating' })).status).toBe(204);
    expect(await count()).toBe(1);
    expect((await queue()).find((g) => g.key === `u:${bob.id}`)?.reports.map((r) => r.reason).sort()).toEqual([
      'cheating',
      'offensive_name',
    ]);
  });

  it('lists what the player has open reports about, until an admin closes them', async () => {
    await start();
    const { bob, alex, cara, photo } = await bobAndFriends();
    const mine = async (p: Player) => (await t.http().get('/reports/mine').set(p.auth)).body as MyReports;
    expect(await mine(alex)).toEqual({ submissionIds: [], userIds: [] });

    await report(alex, { submissionId: photo.id, reason: 'inappropriate' });
    await report(alex, { submissionId: photo.id, reason: 'spam' }); // a repeat: not stored
    await report(alex, { userId: bob.id, reason: 'offensive_name' });
    expect(await mine(alex)).toEqual({ submissionIds: [photo.id], userIds: [bob.id] });
    expect(await mine(cara)).toEqual({ submissionIds: [], userIds: [] });
    expect((await t.http().get('/reports/mine')).status).toBe(401);

    await t.http().post('/admin/report-groups/close').set(ADMIN).send({ userId: bob.id, outcome: 'dismissed' });
    expect(await mine(alex)).toEqual({ submissionIds: [photo.id], userIds: [] });
  });

  it('no server code builds SQL from raw strings', () => {
    const src = path.join(import.meta.dirname, '..', 'src');
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = path.join(dir, f);
        return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
      });
    const offenders = files(src).filter((f) => /\bsql\.raw\s*\(/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe('alert emails', () => {
  it('sends nothing when email is not set up', async () => {
    await start();
    const { alex, photo } = await bobAndFriends();
    await report(alex, { submissionId: photo.id, reason: 'inappropriate' });
    await sendReportAlerts(t.ctx);
    expect(t.mails).toEqual([]);
  });

  it('sends a digest at most every 10 minutes, as plain text with notes on one quoted line', async () => {
    await start(MAIL);
    const { bob, alex, cara, photo } = await bobAndFriends();
    await report(alex, { submissionId: photo.id, reason: 'inappropriate', note: 'bad\nSubject: fake header' });
    await sendReportAlerts(t.ctx);
    expect(t.mails).toHaveLength(1);
    const [mail] = t.mails;
    expect(mail).toMatchObject({ to: 'admin@test.local', subject: 'Eyes Peeled: 1 new report' });
    expect(mail!.text).toContain('- inappropriate · photo by @bob');
    expect(mail!.text).toContain('"bad Subject: fake header"');
    expect(mail!.text).not.toMatch(/^Subject:/m);

    // Already mailed, and a new one waits for the 10-minute slot.
    await sendReportAlerts(t.ctx);
    await report(cara, { userId: bob.id, reason: 'offensive_name' });
    await sendReportAlerts(t.ctx);
    expect(t.mails).toHaveLength(1);
    t.setNow(new Date(new Date('2026-11-14T18:00:00Z').getTime() + ALERT_EVERY_MS + 1000).toISOString());
    await sendReportAlerts(t.ctx);
    expect(t.mails).toHaveLength(2);
    expect(t.mails[1]!.text).toContain('offensive_name · player @bob');
    expect(t.mails[1]!.text).not.toContain('inappropriate ·');
  });

  it('reminds once about reports still open after 20 hours', async () => {
    await start(MAIL);
    const { alex, photo } = await bobAndFriends();
    await report(alex, { submissionId: photo.id, reason: 'inappropriate' });
    await sendReportAlerts(t.ctx);
    t.setNow(new Date(new Date('2026-11-14T18:00:00Z').getTime() + REMIND_AFTER_MS + 60_000).toISOString());
    await sendReportAlerts(t.ctx);
    await sendReportAlerts(t.ctx);
    expect(t.mails.map((m) => m.subject)).toEqual(['Eyes Peeled: 1 new report', 'Eyes Peeled: 1 report open for 20+ hours']);
  });

  it('tries again when sending fails', async () => {
    await start(MAIL);
    const { alex, photo } = await bobAndFriends();
    await report(alex, { submissionId: photo.id, reason: 'inappropriate' });
    t.setMailFails(true);
    await sendReportAlerts(t.ctx);
    t.setMailFails(false);
    t.setNow(new Date(new Date('2026-11-14T18:00:00Z').getTime() + ALERT_EVERY_MS + 1000).toISOString());
    await sendReportAlerts(t.ctx);
    expect(t.mails).toHaveLength(1);
  });
});

describe('the queue tabs', () => {
  it('sorts each kind into its tab, oldest first, with counts', async () => {
    await start();
    const { bob, alex, cara, photo } = await bobAndFriends();
    // Oldest: a photo report. Then a name report. Newest: cara disputes her own rejected photo.
    await report(alex, { submissionId: photo.id, reason: 'inappropriate' });
    t.setNow('2026-11-14T18:05:00Z');
    await report(alex, { userId: bob.id, reason: 'offensive_name' });
    t.setNow('2026-11-14T18:10:00Z');
    t.setVerdict({ detected: false, confidence: 0.2 });
    const rejected = await snap(cara, 1);
    expect(rejected.status).toBe('invalid');
    await report(cara, { submissionId: rejected.id, reason: 'wrong_result' });

    const keys = async (q: string) => (await queue(q)).map((g) => g.key);
    expect(await keys('?order=oldest')).toEqual([`s:${photo.id}`, `u:${bob.id}`, `s:${rejected.id}`]);
    expect(await keys('')).toEqual([`s:${rejected.id}`, `u:${bob.id}`, `s:${photo.id}`]);
    expect(await keys('?kind=disputed')).toEqual([`s:${rejected.id}`]);
    expect(await keys('?kind=photo')).toEqual([`s:${photo.id}`]);
    expect(await keys('?kind=player')).toEqual([`u:${bob.id}`]);
    expect(await keys('?order=oldest&offset=2')).toEqual([`s:${rejected.id}`]);
    expect((await t.http().get('/admin/reports?kind=nope').set(ADMIN)).status).toBe(400);

    const counts = (await t.http().get('/admin/reports/counts').set(ADMIN)).body as AdminReportCounts;
    expect(counts).toEqual({ all: 3, disputed: 1, photo: 1, player: 1, auto: 0 });
    expect((await t.http().get('/admin/reports/counts')).status).toBe(404);

    await t.http().post('/admin/report-groups/close').set(ADMIN).send({ userId: bob.id, outcome: 'dismissed' });
    expect((await t.http().get('/admin/reports/counts').set(ADMIN)).body).toEqual({ all: 2, disputed: 1, photo: 1, player: 0, auto: 0 });
    expect((await t.http().get('/admin/reports/counts?status=dismissed').set(ADMIN)).body).toMatchObject({ all: 1, player: 1 });
  });
});
