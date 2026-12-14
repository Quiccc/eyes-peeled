import 'reflect-metadata';

import { createHash, KeyObject, sign, webcrypto } from 'node:crypto';
import { readdirSync } from 'node:fs';

import * as x509 from '@peculiar/x509';
import { encode as encodeCbor } from 'cbor-x';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Daily } from '@shared/types';

import { reports, submissions } from '../src/db/schema';
import { appleNonce, requestHashFor, type PlayIntegrityPayload } from '../src/services/attestation';
import { jpeg, startTestServer, type TestServer } from './helpers';

x509.cryptoProvider.set(webcrypto as Crypto);

let t: TestServer;
afterEach(() => t?.close());

type Auth = { Authorization: string };
const sha256 = (d: Buffer | string) => createHash('sha256').update(d).digest();
const ADMIN = { Authorization: 'Bearer admin-token-admin-token-admin-token-12' };
const APP_ID = 'PYZMZT25RA.com.eyespeeled.app';

async function firstWord(auth: Auth) {
  return ((await t.http().get('/daily').set(auth)).body as Daily).words[0]!;
}

async function upload(auth: Auth, wordId: string, photo: Buffer, attestation?: unknown) {
  const req = t.http().post(`/words/${wordId}/submissions`).set(auth);
  if (attestation !== undefined) req.field('attestation', JSON.stringify(attestation));
  return req.attach('photo', photo, 'p.jpg');
}

async function stored(id: string) {
  const [row] = await t.ctx.db.select().from(submissions).where(eq(submissions.id, id));
  return row!;
}

const storedPhotos = () => readdirSync(t.storageDir, { recursive: true }).filter((f) => String(f).endsWith('.jpg'));

// ---- Android -------------------------------------------------------------------------

/** A Play Integrity fake: tokens are JSON payloads, so each test writes the verdict it wants. */
function playFake() {
  t.setAttestation({ playIntegrity: { decode: async (token) => JSON.parse(token) as PlayIntegrityPayload } });
}

function playToken(requestHash: string, over: Partial<PlayIntegrityPayload> = {}) {
  return JSON.stringify({
    requestDetails: {
      requestPackageName: 'com.eyespeeled.app',
      requestHash,
      timestampMillis: String(t.ctx.clock.now().getTime() - 2000),
    },
    appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED', packageName: 'com.eyespeeled.app' },
    deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_BASIC_INTEGRITY', 'MEETS_DEVICE_INTEGRITY', 'MEETS_STRONG_INTEGRITY'] },
    ...over,
  });
}

describe('requestHashFor', () => {
  // The same vector is checked in the app (mobile/src/features/hunt/__tests__/attestation.test.ts).
  it('matches the app for a known photo and word', () => {
    const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    expect(requestHashFor(photo, '11111111-2222-3333-4444-555555555555')).toBe(
      'f00a71da85452583defa7cb12e79e8566cc6198dec38f5e9fa9e61a1cea4fbe0',
    );
  });
});

describe('attestation: log mode (the default)', () => {
  beforeEach(async () => {
    t = await startTestServer();
  });

  it('records a missing attestation and still checks the photo', async () => {
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    const res = await upload(a.auth, word.id, jpeg());
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('valid');
    expect((await stored(res.body.id)).attestation).toBe('missing');
  });

  it('records a verified Play Integrity token', async () => {
    playFake();
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    const photo = jpeg();
    const res = await upload(a.auth, word.id, photo, { platform: 'android', token: playToken(requestHashFor(photo, word.id)) });
    expect((await stored(res.body.id)).attestation).toBe('verified');
  });

  it('accepts a phone without hardware-backed integrity as weak, and flags its find', async () => {
    playFake();
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    const photo = jpeg();
    const token = playToken(requestHashFor(photo, word.id), {
      deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_BASIC_INTEGRITY', 'MEETS_DEVICE_INTEGRITY'] },
    });
    const res = await upload(a.auth, word.id, photo, { platform: 'android', token });
    expect(res.body.status).toBe('valid');
    expect((await stored(res.body.id)).attestation).toBe('verified_weak');
    const [flag] = await t.ctx.db.select().from(reports).where(eq(reports.submissionId, res.body.id));
    expect(flag!.note).toMatch(/Weak device check/);
  });

  it('treats an unknown app that can record or control the screen as weak', async () => {
    playFake();
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    const photo = jpeg();
    const token = playToken(requestHashFor(photo, word.id), {
      environmentDetails: { appAccessRiskVerdict: { appsDetected: ['KNOWN_INSTALLED', 'UNKNOWN_CAPTURING'] } },
    });
    const res = await upload(a.auth, word.id, photo, { platform: 'android', token });
    expect((await stored(res.body.id)).attestation).toBe('verified_weak');
    // Apps from Play (a screen reader, say) are fine.
    const [, w2] = ((await t.http().get('/daily').set(a.auth)).body as Daily).words;
    const photo2 = jpeg();
    const known = playToken(requestHashFor(photo2, w2!.id), {
      environmentDetails: { appAccessRiskVerdict: { appsDetected: ['KNOWN_INSTALLED', 'KNOWN_CAPTURING'] } },
    });
    const res2 = await upload(a.auth, w2!.id, photo2, { platform: 'android', token: known });
    expect((await stored(res2.body.id)).attestation).toBe('verified');
    expect(await t.ctx.db.select().from(reports).where(eq(reports.submissionId, res2.body.id))).toHaveLength(0);
  });

  it('flags a find whose attestation failed', async () => {
    playFake();
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    const res = await upload(a.auth, word.id, jpeg(), { platform: 'android', token: playToken('not-this-photo') });
    expect(res.body.status).toBe('valid');
    expect((await stored(res.body.id)).attestation).toBe('failed');
    const [flag] = await t.ctx.db.select().from(reports).where(eq(reports.submissionId, res.body.id));
    expect(flag).toMatchObject({ reason: 'auto_flag', reporterId: null });
    expect(flag!.note).toMatch(/Device check failed/);
  });

  it('treats an unreadable attestation field as failed', async () => {
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    const res = await t.http().post(`/words/${word.id}/submissions`).set(a.auth).field('attestation', '{nope').attach('photo', jpeg(), 'p.jpg');
    expect((await stored(res.body.id)).attestation).toBe('failed');
  });
});

describe('attestation: enforce mode', () => {
  beforeEach(async () => {
    t = await startTestServer({ ATTESTATION_MODE: 'enforce' });
    playFake();
  });

  it('refuses an upload without attestation before storing or checking it', async () => {
    let checked = 0;
    t.setVerdict(() => {
      checked++;
      return { detected: true, confidence: 0.9 };
    });
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    const res = await upload(a.auth, word.id, jpeg());
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('attestation_failed');
    expect(checked).toBe(0);
    expect(storedPhotos()).toHaveLength(0);
    expect(await t.ctx.db.select().from(submissions)).toHaveLength(0);
  });

  it('accepts a token for this photo and word', async () => {
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    const photo = jpeg();
    const res = await upload(a.auth, word.id, photo, { platform: 'android', token: playToken(requestHashFor(photo, word.id)) });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('valid');
  });

  it('refuses a token made for other bytes, another word, or an old token', async () => {
    const a = await t.signIn('alex');
    const [w1, w2] = ((await t.http().get('/daily').set(a.auth)).body as Daily).words;
    const photo = jpeg();
    const otherPhoto = await upload(a.auth, w1!.id, photo, { platform: 'android', token: playToken(requestHashFor(jpeg(), w1!.id)) });
    expect(otherPhoto.status).toBe(403);
    const otherWord = await upload(a.auth, w1!.id, photo, { platform: 'android', token: playToken(requestHashFor(photo, w2!.id)) });
    expect(otherWord.status).toBe(403);
    const old = playToken(requestHashFor(photo, w1!.id), {
      requestDetails: {
        requestPackageName: 'com.eyespeeled.app',
        requestHash: requestHashFor(photo, w1!.id),
        timestampMillis: String(t.ctx.clock.now().getTime() - 10 * 60_000),
      },
    });
    expect((await upload(a.auth, w1!.id, photo, { platform: 'android', token: old })).status).toBe(403);
  });

  it('accepts a weak device check (the find is flagged instead)', async () => {
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    const photo = jpeg();
    const token = playToken(requestHashFor(photo, word.id), { deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] } });
    const res = await upload(a.auth, word.id, photo, { platform: 'android', token });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('valid');
  });

  it('refuses emulators, rooted devices and sideloaded copies', async () => {
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    const photo = jpeg();
    const hash = requestHashFor(photo, word.id);
    const emulator = playToken(hash, { deviceIntegrity: { deviceRecognitionVerdict: [] } });
    const sideloaded = playToken(hash, { appIntegrity: { appRecognitionVerdict: 'UNRECOGNIZED_VERSION', packageName: 'com.eyespeeled.app' } });
    expect((await upload(a.auth, word.id, photo, { platform: 'android', token: emulator })).status).toBe(403);
    expect((await upload(a.auth, word.id, photo, { platform: 'android', token: sideloaded })).status).toBe(403);
  });

  it('refuses when Google cannot decode the token', async () => {
    t.setAttestation({
      playIntegrity: {
        decode: async () => {
          throw new Error('decodeIntegrityToken failed: 400');
        },
      },
    });
    const a = await t.signIn('alex');
    const word = await firstWord(a.auth);
    expect((await upload(a.auth, word.id, jpeg(), { platform: 'android', token: 'forged' })).status).toBe(403);
  });
});

// ---- iOS: App Attest, with a test root CA standing in for Apple's ------------------------

const EC = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN = { name: 'ECDSA', hash: 'SHA-256' } as const;

/** A root and intermediate CA like Apple's, valid around the test clock. */
async function testCa() {
  const notBefore = new Date('2026-01-01T00:00:00Z');
  const notAfter = new Date('2027-01-01T00:00:00Z');
  const rootKeys = await webcrypto.subtle.generateKey(EC, false, ['sign', 'verify']);
  const root = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: '01',
    name: 'CN=Test App Attestation Root CA',
    notBefore,
    notAfter,
    keys: rootKeys,
    signingAlgorithm: SIGN,
    extensions: [new x509.BasicConstraintsExtension(true, undefined, true)],
  });
  const interKeys = await webcrypto.subtle.generateKey(EC, false, ['sign', 'verify']);
  const inter = await x509.X509CertificateGenerator.create({
    serialNumber: '02',
    subject: 'CN=Test App Attestation CA 1',
    issuer: root.subject,
    notBefore,
    notAfter,
    publicKey: interKeys.publicKey,
    signingKey: rootKeys.privateKey,
    signingAlgorithm: SIGN,
    extensions: [new x509.BasicConstraintsExtension(true, 0, true)],
  });
  return { root, inter, interKeys, notBefore, notAfter };
}

type Ca = Awaited<ReturnType<typeof testCa>>;

/** A device key and Apple's attestation of it for `challenge`, as DCAppAttestService would make them. */
async function attestedKey(ca: Ca, challenge: string, opts: { appId?: string; aaguid?: string; counter?: number } = {}) {
  const keys = await webcrypto.subtle.generateKey(EC, true, ['sign', 'verify']);
  const point = Buffer.from(await webcrypto.subtle.exportKey('raw', keys.publicKey));
  const keyIdBytes = sha256(point);
  const keyId = keyIdBytes.toString('base64');

  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(opts.counter ?? 0);
  const idLen = Buffer.alloc(2);
  idLen.writeUInt16BE(keyIdBytes.length);
  const aaguid = Buffer.alloc(16);
  aaguid.write(opts.aaguid ?? 'appattest');
  const authData = Buffer.concat([sha256(opts.appId ?? APP_ID), Buffer.from([0x40]), counter, aaguid, idLen, keyIdBytes]);
  // The Expo module hashes the challenge string as UTF-8 for clientDataHash.
  const nonce = sha256(Buffer.concat([authData, sha256(challenge)]));
  const nonceExt = Buffer.concat([Buffer.from([0x30, 0x24, 0xa1, 0x22, 0x04, 0x20]), nonce]);
  const cred = await x509.X509CertificateGenerator.create({
    serialNumber: '03',
    subject: 'CN=credential',
    issuer: ca.inter.subject,
    notBefore: ca.notBefore,
    notAfter: ca.notAfter,
    publicKey: keys.publicKey,
    signingKey: ca.interKeys.privateKey,
    signingAlgorithm: SIGN,
    extensions: [new x509.Extension('1.2.840.113635.100.8.2', false, nonceExt)],
  });
  const attestation = Buffer.from(
    encodeCbor({
      fmt: 'apple-appattest',
      attStmt: { x5c: [Buffer.from(cred.rawData), Buffer.from(ca.inter.rawData)], receipt: Buffer.from('receipt') },
      authData,
    }),
  ).toString('base64');
  return { keyId, attestation, privateKey: KeyObject.from(keys.privateKey), credDer: Buffer.from(cred.rawData), nonce };
}

/** An assertion over `clientData` with the given counter, as generateAssertionAsync would make it. */
function assertion(privateKey: KeyObject, clientData: string, counter: number, appId = APP_ID) {
  const c = Buffer.alloc(4);
  c.writeUInt32BE(counter);
  const authenticatorData = Buffer.concat([sha256(appId), Buffer.from([0x40]), c]);
  const nonce = sha256(Buffer.concat([authenticatorData, sha256(clientData)]));
  const signature = sign('sha256', nonce, privateKey);
  return Buffer.from(encodeCbor({ signature, authenticatorData })).toString('base64');
}

async function challenge(auth: Auth): Promise<string> {
  const res = await t.http().get('/attest/challenge').set(auth);
  expect(res.status).toBe(200);
  return res.body.challenge as string;
}

describe('attestation: iOS App Attest', () => {
  let ca: Ca;
  beforeEach(async () => {
    t = await startTestServer({ ATTESTATION_MODE: 'enforce' });
    ca = await testCa();
    t.setAttestation({ appleRootPem: ca.root.toString('pem') });
  });

  it('reads the nonce out of the credential certificate', async () => {
    const key = await attestedKey(ca, 'c');
    expect(appleNonce(key.credDer).equals(key.nonce)).toBe(true);
  });

  it('registers a key, then accepts uploads signed with it once each', async () => {
    const a = await t.signIn('alex');
    const c = await challenge(a.auth);
    const key = await attestedKey(ca, c);
    expect((await t.http().post('/attest/ios').set(a.auth).send({ keyId: key.keyId, attestation: key.attestation, challenge: c })).status).toBe(204);

    const word = await firstWord(a.auth);
    const photo = jpeg();
    const field = { platform: 'ios', keyId: key.keyId, assertion: assertion(key.privateKey, requestHashFor(photo, word.id), 1) };
    const ok = await upload(a.auth, word.id, photo, field);
    expect(ok.status).toBe(200);
    expect((await stored(ok.body.id)).attestation).toBe('verified');

    // The same assertion again (a replay) is refused: its counter didn't go up.
    const [, w2] = ((await t.http().get('/daily').set(a.auth)).body as Daily).words;
    const photo2 = jpeg();
    const replay = { platform: 'ios', keyId: key.keyId, assertion: assertion(key.privateKey, requestHashFor(photo2, w2!.id), 1) };
    expect((await upload(a.auth, w2!.id, photo2, replay)).status).toBe(403);
    const next = { platform: 'ios', keyId: key.keyId, assertion: assertion(key.privateKey, requestHashFor(photo2, w2!.id), 2) };
    expect((await upload(a.auth, w2!.id, photo2, next)).status).toBe(200);
  });

  it("refuses an assertion for other bytes, from another app, or with another player's key", async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bea');
    const c = await challenge(a.auth);
    const key = await attestedKey(ca, c);
    await t.http().post('/attest/ios').set(a.auth).send({ keyId: key.keyId, attestation: key.attestation, challenge: c });

    const word = await firstWord(a.auth);
    const photo = jpeg();
    const hash = requestHashFor(photo, word.id);
    const otherBytes = { platform: 'ios', keyId: key.keyId, assertion: assertion(key.privateKey, requestHashFor(jpeg(), word.id), 1) };
    expect((await upload(a.auth, word.id, photo, otherBytes)).status).toBe(403);
    const otherApp = { platform: 'ios', keyId: key.keyId, assertion: assertion(key.privateKey, hash, 2, 'XXXXXXXXXX.com.other.app') };
    expect((await upload(a.auth, word.id, photo, otherApp)).status).toBe(403);
    const bWord = await firstWord(b.auth);
    const asBea = { platform: 'ios', keyId: key.keyId, assertion: assertion(key.privateKey, requestHashFor(photo, bWord.id), 3) };
    expect((await upload(b.auth, bWord.id, photo, asBea)).status).toBe(403);
  });

  it('refuses a registration with a used, foreign or made-up challenge', async () => {
    const a = await t.signIn('alex');
    const b = await t.signIn('bea');
    const c = await challenge(a.auth);
    const key = await attestedKey(ca, c);
    expect((await t.http().post('/attest/ios').set(b.auth).send({ keyId: key.keyId, attestation: key.attestation, challenge: c })).status).toBe(400);
    // Bea can't use Alex's challenge (nor use it up); Alex can, once.
    expect((await t.http().post('/attest/ios').set(a.auth).send({ keyId: key.keyId, attestation: key.attestation, challenge: c })).status).toBe(204);
    expect((await t.http().post('/attest/ios').set(a.auth).send({ keyId: key.keyId, attestation: key.attestation, challenge: c })).status).toBe(400);
    const made = await attestedKey(ca, 'made-up');
    const res = await t.http().post('/attest/ios').set(a.auth).send({ keyId: made.keyId, attestation: made.attestation, challenge: 'made-up' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('attestation_failed');
  });

  it('refuses attestations from another root, another app, a development key, or a used key', async () => {
    const a = await t.signIn('alex');
    const post = (key: { keyId: string; attestation: string }, c: string) =>
      t.http().post('/attest/ios').set(a.auth).send({ keyId: key.keyId, attestation: key.attestation, challenge: c });

    const c1 = await challenge(a.auth);
    expect((await post(await attestedKey(await testCa(), c1), c1)).status).toBe(400);
    const c2 = await challenge(a.auth);
    expect((await post(await attestedKey(ca, c2, { appId: 'XXXXXXXXXX.com.other.app' }), c2)).status).toBe(400);
    const c3 = await challenge(a.auth);
    expect((await post(await attestedKey(ca, c3, { aaguid: 'appattestdevelop' }), c3)).status).toBe(400);
    const c4 = await challenge(a.auth);
    expect((await post(await attestedKey(ca, c4, { counter: 5 }), c4)).status).toBe(400);
    const c5 = await challenge(a.auth);
    const key = await attestedKey(ca, c5);
    expect((await post({ keyId: key.keyId, attestation: key.attestation }, c5)).status).toBe(204);
  });

  it('refuses a key id that does not match the attested key', async () => {
    const a = await t.signIn('alex');
    const c = await challenge(a.auth);
    const key = await attestedKey(ca, c);
    const other = await attestedKey(ca, 'x');
    const res = await t.http().post('/attest/ios').set(a.auth).send({ keyId: other.keyId, attestation: key.attestation, challenge: c });
    expect(res.status).toBe(400);
  });
});

// ---- automatic flags ------------------------------------------------------------------

describe('auto flags', () => {
  beforeEach(async () => {
    t = await startTestServer({ ADMIN_TOKEN: ADMIN.Authorization.slice(7) });
  });

  async function find(verdict: Parameters<TestServer['setVerdict']>[0]) {
    t.setVerdict(verdict);
    const a = await t.signIn(`p${Math.floor(Math.random() * 1e6)}`);
    const word = await firstWord(a.auth);
    const res = await upload(a.auth, word.id, jpeg());
    await t.ctx.queue.idle();
    return res.body.id as string;
  }
  const flagsOn = (id: string) => t.ctx.db.select().from(reports).where(eq(reports.submissionId, id));

  it('flags a find Claude says is a photo of a screen, without changing its verdict', async () => {
    const id = await find({ detected: true, confidence: 0.95, source: 'screen', sourceReason: 'Moiré and a phone bezel.' });
    expect((await stored(id)).status).toBe('valid');
    expect((await stored(id)).source).toBe('screen');
    const [flag] = await flagsOn(id);
    expect(flag!.note).toBe('Auto: Claude says it looks like a photo of a screen: Moiré and a phone bezel.');
  });

  it('flags a borderline pass', async () => {
    const id = await find({ detected: true, confidence: 0.75, source: 'live' });
    const [flag] = await flagsOn(id);
    expect(flag!.note).toMatch(/Borderline pass: confidence 0.75, threshold 0.70/);
  });

  it('leaves clean finds and rejected photos alone', async () => {
    expect(await flagsOn(await find({ detected: true, confidence: 0.95, source: 'live' }))).toHaveLength(0);
    expect(await flagsOn(await find({ detected: true, confidence: 0.95, source: 'unsure' }))).toHaveLength(0);
    const rejected = await find({ detected: false, confidence: 0.1, source: 'screen' });
    expect((await stored(rejected)).source).toBe('screen');
    expect(await flagsOn(rejected)).toHaveLength(0);
  });

  it('shows flags in the Auto tab, with the photo source and attestation', async () => {
    const id = await find({ detected: true, confidence: 0.95, source: 'print' });
    const counts = (await t.http().get('/admin/reports/counts').set(ADMIN)).body;
    expect(counts).toMatchObject({ all: 1, auto: 1, photo: 0 });
    const groups = (await t.http().get('/admin/reports?kind=auto').set(ADMIN)).body;
    const group = groups.groups?.[0] ?? groups[0];
    expect(group.submission).toMatchObject({ id, source: 'print', attestation: 'missing' });
    expect(group.reports[0]).toMatchObject({ reason: 'auto_flag', reporter: null });
  });

  it('lets an admin reject or keep a flagged find, which closes the flag', async () => {
    const rejected = await find({ detected: true, confidence: 0.95, source: 'screen' });
    const kept = await find({ detected: true, confidence: 0.95, source: 'screen' });
    expect((await t.http().post(`/admin/submissions/${rejected}/review`).set(ADMIN).send({ decision: 'reject' })).status).toBe(204);
    expect((await t.http().post(`/admin/submissions/${kept}/review`).set(ADMIN).send({ decision: 'keep' })).status).toBe(204);
    expect((await stored(rejected)).status).toBe('invalid');
    expect((await stored(kept)).status).toBe('valid');
    expect((await flagsOn(rejected))[0]).toMatchObject({ status: 'actioned', review: 'reject' });
    expect((await flagsOn(kept))[0]).toMatchObject({ status: 'dismissed', review: 'keep' });
  });

  it('does not let players file auto flags', async () => {
    const id = await find({ detected: true, confidence: 0.95, source: 'live' });
    const a = await t.signIn('alex');
    const res = await t.http().post('/reports').set(a.auth).send({ submissionId: id, reason: 'auto_flag' });
    expect(res.status).toBe(400);
  });
});
