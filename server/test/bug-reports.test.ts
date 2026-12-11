import { existsSync } from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { BugReportRequest } from '@shared/types';

import type { AdminBugReport } from '../src/dto/admin';
import { ALERT_EVERY_MS, sendReportAlerts } from '../src/services/report-alerts';
import { jpeg, startTestServer, type TestServer } from './helpers';

/** Bug reports from the app: filing, the admin Bugs page, alert emails and account deletion. */

let t: TestServer;
afterEach(async () => {
  await (t as TestServer | undefined)?.close();
  t = undefined as unknown as TestServer;
});

const ADMIN = { Authorization: 'Bearer test-admin-token' };
const MAIL = { SMTP_URL: 'smtp://mail.test:25', MAIL_FROM: 'alerts@test.local', REPORT_ALERT_TO: 'admin@test.local' };
const start = (env: Record<string, string> = {}) => startTestServer({ ADMIN_TOKEN: 'test-admin-token', ...env }).then((s) => (t = s));

type Player = Awaited<ReturnType<TestServer['signIn']>>;

const DEVICE = { appVersion: '1.0.0', build: '12', platform: 'android', osVersion: '17', deviceModel: 'Pixel 10', locale: 'tr' };

function fileBug(p: Player, report: Partial<BugReportRequest> | string, screenshot?: Buffer) {
  const req = t
    .http()
    .post('/bug-reports')
    .set(p.auth)
    .field('report', typeof report === 'string' ? report : JSON.stringify({ description: 'The sign-in text is missing letters.', ...DEVICE, ...report }));
  return screenshot ? req.attach('screenshot', screenshot, 'shot.jpg') : req;
}

const bugs = async (status = 'open') => (await t.http().get(`/admin/bugs?status=${status}`).set(ADMIN)).body as AdminBugReport[];

describe('filing a bug report', () => {
  it('stores the description, device details and screenshot for the admins', async () => {
    await start();
    const alex = await t.signIn('alex');
    expect((await fileBug(alex, { description: 'Line one\nline two' }, jpeg())).status).toBe(204);

    const [bug] = await bugs();
    expect(bug).toMatchObject({
      status: 'open',
      description: 'Line one line two',
      reporter: 'alex',
      device: DEVICE,
      closedAt: null,
    });
    expect(bug!.screenshotUrl).toMatch(/^http:\/\/test\.local\/files\/.+\/bug-.+\.jpg\?exp=/);
    const shot = await t.http().get(bug!.screenshotUrl!.replace('http://test.local', ''));
    expect(shot.status).toBe(200);
  });

  it('works without a screenshot or device details', async () => {
    await start();
    const alex = await t.signIn('alex');
    const res = await t.http().post('/bug-reports').set(alex.auth).field('report', JSON.stringify({ description: 'Ten chars!' }));
    expect(res.status).toBe(204);
    expect((await bugs())[0]).toMatchObject({ screenshotUrl: null, device: { platform: null, deviceModel: null } });
  });

  it('refuses a missing, short or long description, bad JSON and a screenshot that is not a JPEG', async () => {
    await start();
    const alex = await t.signIn('alex');
    expect((await fileBug(alex, { description: 'short' })).status).toBe(400);
    expect((await fileBug(alex, { description: 'x'.repeat(2001) })).status).toBe(400);
    expect((await fileBug(alex, 'not json')).status).toBe(400);
    expect((await t.http().post('/bug-reports').set(alex.auth)).status).toBe(400);
    expect((await fileBug(alex, {}, Buffer.from('GIF89a not a jpeg'))).status).toBe(400);
    expect(await bugs()).toEqual([]);
  });

  it('needs sign-in', async () => {
    await start();
    expect((await t.http().post('/bug-reports').field('report', JSON.stringify({ description: 'No account here' }))).status).toBe(401);
  });

  it('keeps 5 a day per player and quietly drops the rest', async () => {
    await start();
    const alex = await t.signIn('alex');
    for (let i = 0; i < 7; i++) expect((await fileBug(alex, { description: `Bug number ${i} here` })).status).toBe(204);
    expect(await bugs()).toHaveLength(5);
    t.setNow('2026-11-15T18:01:00Z');
    await fileBug(alex, { description: 'A new day, a new bug' });
    expect(await bugs()).toHaveLength(6);
  });
});

describe('the admin Bugs page', () => {
  it('lists open bugs newest first, closes and reopens them', async () => {
    await start();
    const alex = await t.signIn('alex');
    await fileBug(alex, { description: 'The first bug report' });
    t.setNow('2026-11-14T18:05:00Z');
    await fileBug(alex, { description: 'The second bug report' });

    const open = await bugs();
    expect(open.map((b) => b.description)).toEqual(['The second bug report', 'The first bug report']);
    expect((await t.http().post(`/admin/bugs/${open[0]!.id}/status`).set(ADMIN).send({ status: 'closed' })).status).toBe(204);
    expect((await bugs()).map((b) => b.description)).toEqual(['The first bug report']);
    expect((await bugs('closed'))[0]).toMatchObject({ description: 'The second bug report', closedAt: '2026-11-14T18:05:00.000Z' });

    await t.http().post(`/admin/bugs/${open[0]!.id}/status`).set(ADMIN).send({ status: 'open' });
    expect(await bugs()).toHaveLength(2);
  });

  it('refuses bad input and unknown ids, and hides the page from players', async () => {
    await start();
    const alex = await t.signIn('alex');
    expect((await t.http().get('/admin/bugs?status=nope').set(ADMIN)).status).toBe(400);
    expect((await t.http().post('/admin/bugs/not-an-id/status').set(ADMIN).send({ status: 'closed' })).status).toBe(400);
    expect(
      (await t.http().post('/admin/bugs/00000000-0000-4000-8000-000000000000/status').set(ADMIN).send({ status: 'closed' })).status,
    ).toBe(404);
    expect((await t.http().get('/admin/bugs').set(alex.auth)).status).toBe(404);
  });

  it('keeps the bug report when the player deletes their account, without the screenshot', async () => {
    await start();
    const alex = await t.signIn('alex');
    await fileBug(alex, {}, jpeg());
    const key = new URL((await bugs())[0]!.screenshotUrl!).pathname.replace('/files/', '');
    expect(existsSync(path.join(t.storageDir, key))).toBe(true);

    expect((await t.http().delete('/me').set(alex.auth).send({})).status).toBe(204);
    expect((await bugs())[0]).toMatchObject({ reporter: null, screenshotUrl: null });
    expect(existsSync(path.join(t.storageDir, key))).toBe(false);
  });
});

describe('alert emails', () => {
  it('mails new bug reports with the next digest, once', async () => {
    await start(MAIL);
    const alex = await t.signIn('alex');
    await fileBug(alex, { description: 'Crash on start\nSubject: fake header' });
    await sendReportAlerts(t.ctx);
    expect(t.mails).toHaveLength(1);
    expect(t.mails[0]).toMatchObject({ to: 'admin@test.local', subject: 'Eyes Peeled: 1 new bug report' });
    expect(t.mails[0]!.text).toContain('- @alex · android 1.0.0 (12) · "Crash on start Subject: fake header"');
    expect(t.mails[0]!.text).not.toMatch(/^Subject:/m);

    t.setNow(new Date(new Date('2026-11-14T18:00:00Z').getTime() + ALERT_EVERY_MS + 1000).toISOString());
    await sendReportAlerts(t.ctx);
    expect(t.mails).toHaveLength(1);
  });
});
