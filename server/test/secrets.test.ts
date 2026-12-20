import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';

import Anthropic from '@anthropic-ai/sdk';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Daily } from '@shared/types';

import { createApp } from '../src/app';
import { claudeVerifier } from '../src/services/claude-verifier';
import { claudeTranslator } from '../src/services/word-translator';
import { jpeg, startTestServer, type TestServer } from './helpers';

/**
 * Secrets never leave the server: not in a response (body or headers), not in the logs, whatever a request
 * does. Every secret gets a unique canary value; the test makes ordinary, broken and hostile requests and
 * looks for the canaries in everything that comes back and everything logged.
 */

// Every log line, at every level, goes here instead of being dropped under vitest. pino-http's per-request
// loggers are children of this one, so their lines land here too.
const logLines = vi.hoisted(() => [] as string[]);
vi.mock('../src/lib/logger', async () => {
  const { pino } = await import('pino');
  const sink = new Writable({
    write(chunk, _enc, done) {
      logLines.push(String(chunk));
      done();
    },
  });
  return { logger: pino({ level: 'trace' }, sink) };
});

const tag = Math.random().toString(36).slice(2, 10);
const CANARIES = {
  ANTHROPIC_API_KEY: `sk-ant-canary-${tag}-anthropic-key-0000000000`,
  JWT_SECRET: `canary-${tag}-jwt-secret-000000000000000000`,
  FILE_URL_SECRET: `canary-${tag}-file-url-secret-0000000000000`,
  ADMIN_TOKEN: `canary-${tag}-admin-token-00000000000000000`,
  REVENUECAT_SECRET_KEY: `sk_canary${tag}revenuecat000000000000`,
  REVENUECAT_WEBHOOK_AUTH: `canary-${tag}-revenuecat-webhook-auth-0000`,
  EXPO_ACCESS_TOKEN: `canary-${tag}-expo-access-token-00000000000`,
  SMTP_URL: `smtps://alerts:canary-${tag}-smtp-password@smtp.example.com:465`,
  PLAY_INTEGRITY_SA_JSON: Buffer.from(JSON.stringify({ private_key: `canary-${tag}-play-integrity-key` })).toString('base64'),
  APPLE_PRIVATE_KEY: `canary-${tag}-apple-private-key-000000000000`,
};
/** What to look for: each canary, and the parts of it that could leak alone (the SMTP password, the decoded key). */
const NEEDLES: [string, string][] = [
  ...Object.entries(CANARIES),
  ['SMTP_URL password', `canary-${tag}-smtp-password`],
  ['PLAY_INTEGRITY_SA_JSON key', `canary-${tag}-play-integrity-key`],
];
const ADMIN = { Authorization: `Bearer ${CANARIES.ADMIN_TOKEN}` };
/** The server's env: the canaries, plus what SMTP_URL needs next to it. */
const ENV = { ...CANARIES, MAIL_FROM: 'alerts@example.com', REPORT_ALERT_TO: 'admin@example.com' };

/** Every response the test got, as text: status line, headers and body. */
const seen: string[] = [];
async function record(req: request.Test): Promise<request.Response> {
  const res = await req.ok(() => true);
  seen.push(`${res.status} ${JSON.stringify(res.headers)}\n${res.text ?? ''}`);
  return res;
}

function leaks(texts: string[]): string[] {
  return NEEDLES.filter(([, value]) => texts.some((t) => t.includes(value))).map(([name]) => name);
}

/** A real Anthropic client (with the canary key) whose API answers every call with `status`. */
function failingClaude(status: number, sentKeys: string[], who: string) {
  return new Anthropic({
    apiKey: CANARIES.ANTHROPIC_API_KEY,
    // Only the canary key: not an ANTHROPIC_AUTH_TOKEN the machine running the tests may have.
    authToken: null,
    maxRetries: 0,
    fetch: async (_url, init) => {
      const headers = new Headers(init?.headers);
      // The SDK sends the key as x-api-key or as "Authorization: Bearer <key>", depending on its version.
      const key = headers.get('x-api-key') ?? headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
      sentKeys.push(`${who}:${key === CANARIES.ANTHROPIC_API_KEY ? 'canary' : 'other'}`);
      const body = { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } };
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'request-id': 'req_test' } });
    },
  });
}

let t: TestServer;
const dirs: string[] = [];
afterEach(async () => {
  await t?.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('secrets never leave the server', () => {
  it('in no response and no log line, for ordinary, broken and hostile requests', async () => {
    t = await startTestServer(ENV);
    seen.length = 0;
    logLines.length = 0;
    const http = t.http;
    const a = await t.signIn('alex');
    const daily = (await record(http().get('/daily').set(a.auth))).body as Daily;
    const word = daily.words[0]!;

    // Ordinary requests.
    for (const p of ['/health', '/daily', '/me', '/friends', '/leaderboard/today']) {
      await record(http().get(p));
      await record(http().get(p).set(a.auth));
    }

    // Broken ones.
    await record(http().post('/auth/signin').set('content-type', 'application/json').send('{"broken": '));
    await record(http().post('/reports').set(a.auth).set('content-type', 'application/json').send(`{"x":"${'y'.repeat(200_000)}"}`));
    await record(http().get('/users/not-a-uuid').set(a.auth));
    await record(http().get('/words/00000000-0000-0000-0000-000000000000/submissions').set(a.auth));
    await record(http().get('/no-such-route'));
    await record(http().post('/auth/signin').send({ provider: 'google', idToken: 'not-a-real-token' }));
    await record(http().get('/me').set('Authorization', 'Bearer not.a.jwt'));
    await record(http().post('/webhooks/revenuecat').set('Authorization', 'wrong').send({ event: {} }));

    // Files and paths that must not exist, including traversal.
    for (const p of [
      '/.env',
      '/server/.env',
      '/.git/config',
      '/package.json',
      '/src/env.ts',
      '/files/..%2f..%2f.env',
      '/files/%2e%2e/%2e%2e/.env',
      '/files/..%252f..%252f.env',
      '/files/../../.env',
      '/files/..\\..\\.env',
    ]) {
      await record(http().get(p));
    }

    // Admin: a wrong token answers like a missing route; the right one gets data, never config.
    for (const p of ['/admin/check', '/admin/summary', '/admin/words', '/admin/stats', '/admin/schedule?month=2026-11']) {
      await record(http().get(p).set('Authorization', 'Bearer wrong-token-wrong-token-wrong-token-00'));
      await record(http().get(p).set(ADMIN));
    }

    // A crash whose error message holds every secret: the player still gets only a fixed message. Its log
    // lines are left out of the log check below: they hold the secrets only because this fake error does.
    t.setVerdict(() => {
      throw new Error(`verifier exploded (config: ${JSON.stringify(t.ctx.env)})`);
    });
    const beforeCrash = logLines.length;
    // In the background photo check...
    await record(http().post(`/words/${word.id}/submissions`).set(a.auth).attach('photo', jpeg(), 'p.jpg'));
    await t.ctx.queue.idle();
    // ...and inside the request, where the error handler answers.
    const normalize = t.ctx.images.normalize;
    t.ctx.images.normalize = async () => {
      throw new Error(`normalizer exploded (config: ${JSON.stringify(t.ctx.env)})`);
    };
    const crash = await record(http().post(`/words/${word.id}/submissions`).set(a.auth).attach('photo', jpeg(), 'p.jpg'));
    expect(crash.body).toMatchObject({ code: 'server_error' });
    t.ctx.images.normalize = normalize;
    logLines.splice(beforeCrash);

    // Claude itself failing (a real SDK client with the canary key, its API answering 401 and 500): the
    // error goes through the photo check and the admin's auto-translate, and is logged.
    const sentKeys: string[] = [];
    for (const status of [401, 500]) {
      const verifier = claudeVerifier({ model: 'claude-haiku-5-5', client: failingClaude(status, sentKeys, 'verify') });
      t.setVerdict((label) => verifier.verify(jpeg(), label));
      await record(http().post(`/words/${word.id}/submissions`).set(a.auth).attach('photo', jpeg(), 'p.jpg'));
      t.setTranslator(claudeTranslator({ model: 'claude-opus-5-5', client: failingClaude(status, sentKeys, 'translate') }));
      // A new word has no translations yet, so adding it and auto-translate both ask Claude.
      await record(http().post('/admin/words').set(ADMIN).send({ label: `canary lamp ${status}`, difficulty: 'easy' }));
      await record(http().post('/admin/words/translate').set(ADMIN).send({}));
    }
    await t.ctx.queue.idle();
    // The fake API really got the canary key, so the test would see it if anything echoed it.
    expect(new Set(sentKeys)).toEqual(new Set(['verify:canary', 'translate:canary']));

    expect(leaks(seen), 'secrets in responses').toEqual([]);
    expect(leaks(logLines), 'secrets in logs').toEqual([]);
    expect(logLines.length).toBeGreaterThan(10);

    // Error bodies are short and fixed: no stack frames, file paths or library versions.
    const errors = seen.filter((s) => /^5\d\d /.test(s));
    expect(errors.length).toBeGreaterThan(0);
    for (const e of seen.filter((s) => /^[45]\d\d /.test(s))) {
      expect(e).not.toMatch(/\n\s+at |[A-Za-z]:\\|\/src\/|node_modules|x-powered-by/i);
    }
  });

  it('the admin panel serves only its own files', async () => {
    t = await startTestServer(ENV);
    seen.length = 0;
    // A built panel, with a secret-looking file just outside it.
    const root = mkdtempSync(path.join(tmpdir(), 'panel-'));
    dirs.push(root);
    const dist = path.join(root, 'dist');
    mkdirSync(path.join(dist, 'assets'), { recursive: true });
    writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>panel</title>');
    writeFileSync(path.join(dist, 'assets', 'index.js'), 'console.log(1)');
    writeFileSync(path.join(root, '.env'), `ANTHROPIC_API_KEY=${CANARIES.ANTHROPIC_API_KEY}`);
    const app = createApp(t.ctx, { rateLimit: false, adminPanelDir: dist });

    for (const p of [
      '/admin-panel/',
      '/admin-panel/assets/index.js',
      '/admin-panel/../.env',
      '/admin-panel/..%2f.env',
      '/admin-panel/%2e%2e/.env',
      '/admin-panel/assets/..%2f..%2f.env',
      '/admin-panel/..%252f.env',
      '/admin-panel/..\\.env',
      '/admin-panel/assets/index.js.map',
    ]) {
      await record(request(app).get(p));
    }
    expect(leaks(seen)).toEqual([]);
  });
});
