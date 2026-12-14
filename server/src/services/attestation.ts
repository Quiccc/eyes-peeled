import { createHash, createPublicKey, randomBytes, verify as verifySignature, X509Certificate } from 'node:crypto';

import { decode as decodeCbor } from 'cbor-x';
import { importPKCS8, SignJWT } from 'jose';
import { and, eq, gt, lt } from 'drizzle-orm';
import { z } from 'zod';

import type { Ctx } from '../context';
import { appAttestKeys, attestChallenges, type UserRow } from '../db/schema';
import type { AttestationResult } from '../domain/enums';
import { HttpError } from '../lib/errors';
import { logger } from '../lib/logger';

/**
 * Proof that a photo upload comes from the real Eyes Peeled app on a real device, so a script or a
 * modified app can't send pictures it didn't take with the in-app camera (the app has no gallery).
 *
 * - Android: a Play Integrity token (standard request), decoded by Google. Its request hash binds it to
 *   the exact photo and word.
 * - iOS: App Attest. Each install registers a key once (Apple's attestation, POST /attest/ios); every
 *   upload then carries an assertion signed with that key over the same request hash.
 *
 * The app computes the request hash from the bytes it uploads: `requestHashFor` below. Keep them in step
 * with mobile/src/features/hunt/attestation.ts.
 */

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest();
const sha256hex = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

/** What binds an attestation to one upload: hex SHA-256 of "<hex SHA-256 of the photo>:<word id>". */
export function requestHashFor(photo: Buffer, wordId: string): string {
  return sha256hex(`${sha256hex(photo)}:${wordId}`);
}

/** The upload's `attestation` form field, as the app sends it (JSON). */
export const uploadAttestation = z.discriminatedUnion('platform', [
  z.object({ platform: z.literal('android'), token: z.string().min(1).max(12_000) }),
  z.object({ platform: z.literal('ios'), keyId: z.string().min(1).max(200), assertion: z.string().min(1).max(4_000) }),
]);
export type UploadAttestation = z.infer<typeof uploadAttestation>;

/** Parse the form field; anything unreadable counts as a failed attestation (the app never sends that). */
export function parseUploadAttestation(field: unknown): UploadAttestation | 'missing' | 'failed' {
  if (field === undefined || field === '') return 'missing';
  if (typeof field !== 'string') return 'failed';
  try {
    const parsed = uploadAttestation.safeParse(JSON.parse(field));
    return parsed.success ? parsed.data : 'failed';
  } catch {
    return 'failed';
  }
}

/** Checks a photo upload's attestation. Never throws for a bad attestation: it answers 'failed'. */
export async function checkUpload(
  ctx: Ctx,
  user: UserRow,
  attestation: UploadAttestation | 'missing' | 'failed',
  requestHash: string,
): Promise<AttestationResult> {
  if (attestation === 'missing' || attestation === 'failed') return attestation;
  try {
    if (attestation.platform === 'android') return await checkAndroid(ctx, attestation.token, requestHash);
    return (await checkIosAssertion(ctx, user, attestation.keyId, attestation.assertion, requestHash)) ? 'verified' : 'failed';
  } catch (err) {
    // Google unreachable, a malformed token... The upload isn't proven either way.
    logger.warn({ err, userId: user.id, platform: attestation.platform }, 'attestation check failed');
    return 'failed';
  }
}

// ---- Android: Play Integrity ----------------------------------------------------------

/** The decoded token (tokenPayloadExternal), only the fields checked here. */
export type PlayIntegrityPayload = {
  requestDetails?: { requestPackageName?: string; requestHash?: string; timestampMillis?: string };
  appIntegrity?: { appRecognitionVerdict?: string; packageName?: string };
  deviceIntegrity?: { deviceRecognitionVerdict?: string[] };
  accountDetails?: { appLicensingVerdict?: string };
  /** Only when "App access risk" is turned on in Play Console → App integrity → Responses. */
  environmentDetails?: { appAccessRiskVerdict?: { appsDetected?: string[] } };
};

/** Decodes a Play Integrity token through Google. Tests pass a fake. */
export type PlayIntegrityDecoder = { decode(token: string): Promise<PlayIntegrityPayload> };

/** A token older than this is refused: the app asks for one right before each upload. */
const TOKEN_MAX_AGE_MS = 5 * 60_000;

/**
 * Apps Play reports as able to see or drive the screen that didn't come from Play (screen recorders,
 * remote-control and automation tools): a way to feed the camera or the app something else.
 */
const RISKY_APPS = ['UNKNOWN_CAPTURING', 'UNKNOWN_CONTROLLING'];

async function checkAndroid(ctx: Ctx, token: string, requestHash: string): Promise<AttestationResult> {
  const decoder = ctx.attestation.playIntegrity;
  if (!decoder) {
    logger.warn('Play Integrity token sent, but PLAY_INTEGRITY_SA_JSON is not set: not checked');
    return 'failed';
  }
  const p = await decoder.decode(token);
  const age = ctx.clock.now().getTime() - Number(p.requestDetails?.timestampMillis ?? 0);
  const problems = [
    p.requestDetails?.requestPackageName !== ctx.env.ANDROID_PACKAGE && 'package',
    p.requestDetails?.requestHash !== requestHash && 'request hash',
    !(age >= -60_000 && age <= TOKEN_MAX_AGE_MS) && 'age',
    // PLAY_RECOGNIZED: the app and its signing certificate are the ones Google Play distributes.
    p.appIntegrity?.appRecognitionVerdict !== 'PLAY_RECOGNIZED' && `app ${p.appIntegrity?.appRecognitionVerdict}`,
    p.appIntegrity?.packageName !== ctx.env.ANDROID_PACKAGE && 'app package',
    // A genuine Android device with Play services (not an emulator, not rooted as far as Google can tell).
    !p.deviceIntegrity?.deviceRecognitionVerdict?.includes('MEETS_DEVICE_INTEGRITY') &&
      `device ${p.deviceIntegrity?.deviceRecognitionVerdict?.join(',') || 'none'}`,
  ].filter(Boolean);
  if (problems.length) {
    logger.warn({ problems, licensing: p.accountDetails?.appLicensingVerdict }, 'Play Integrity verdict refused');
    return 'failed';
  }
  // Accepted, but weaker: root-hiding tools can fake the basic device check, not the hardware-backed
  // one (MEETS_STRONG_INTEGRITY). Such finds, and those with a risky app running, go to the admins.
  const doubts = [
    !p.deviceIntegrity?.deviceRecognitionVerdict?.includes('MEETS_STRONG_INTEGRITY') && 'no strong integrity',
    ...(p.environmentDetails?.appAccessRiskVerdict?.appsDetected ?? []).filter((a) => RISKY_APPS.includes(a)),
  ].filter(Boolean);
  if (doubts.length) {
    logger.info({ doubts, device: p.deviceIntegrity?.deviceRecognitionVerdict }, 'Play Integrity verdict accepted with doubts');
    return 'verified_weak';
  }
  return 'verified';
}

const serviceAccount = z.object({ client_email: z.string(), private_key: z.string(), token_uri: z.string().optional() });

/**
 * Google's decodeIntegrityToken, signed in as a service account (PLAY_INTEGRITY_SA_JSON, base64 JSON key).
 * The account needs no IAM roles: the Cloud project must only be linked to the app in Play Console.
 */
export function googlePlayIntegrity(opts: { serviceAccountJsonBase64: string; packageName: string }): PlayIntegrityDecoder {
  const sa = serviceAccount.parse(JSON.parse(Buffer.from(opts.serviceAccountJsonBase64, 'base64').toString('utf8')));
  const tokenUri = sa.token_uri ?? 'https://oauth2.googleapis.com/token';
  let cached: { token: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
    const key = await importPKCS8(sa.private_key, 'RS256');
    const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/playintegrity' })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(sa.client_email)
      .setAudience(tokenUri)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);
    const res = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Google token exchange failed: ${res.status}`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    cached = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
    return body.access_token;
  }

  return {
    async decode(token) {
      const res = await fetch(
        `https://playintegrity.googleapis.com/v1/${encodeURIComponent(opts.packageName)}:decodeIntegrityToken`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
          body: JSON.stringify({ integrity_token: token }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      // A 400 is a token Google can't read (forged, from another app): a failed check, not an outage.
      if (!res.ok) throw new Error(`decodeIntegrityToken failed: ${res.status}`);
      const body = (await res.json()) as { tokenPayloadExternal?: PlayIntegrityPayload };
      return body.tokenPayloadExternal ?? {};
    },
  };
}

// ---- iOS: App Attest ------------------------------------------------------------------

/** Apple App Attestation Root CA (www.apple.com/certificateauthority), valid until 2045. SHA-256 1C:B9:82:3B:…:C9:32. */
export const APPLE_APP_ATTEST_ROOT_CA = `-----BEGIN CERTIFICATE-----
MIICITCCAaegAwIBAgIQC/O+DvHN0uD7jG5yH2IXmDAKBggqhkjOPQQDAzBSMSYw
JAYDVQQDDB1BcHBsZSBBcHAgQXR0ZXN0YXRpb24gUm9vdCBDQTETMBEGA1UECgwK
QXBwbGUgSW5jLjETMBEGA1UECAwKQ2FsaWZvcm5pYTAeFw0yMDAzMTgxODMyNTNa
Fw00NTAzMTUwMDAwMDBaMFIxJjAkBgNVBAMMHUFwcGxlIEFwcCBBdHRlc3RhdGlv
biBSb290IENBMRMwEQYDVQQKDApBcHBsZSBJbmMuMRMwEQYDVQQIDApDYWxpZm9y
bmlhMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAERTHhmLW07ATaFQIEVwTtT4dyctdh
NbJhFs/Ii2FdCgAHGbpphY3+d8qjuDngIN3WVhQUBHAoMeQ/cLiP1sOUtgjqK9au
Yen1mMEvRq9Sk3Jm5X8U62H+xTD3FE9TgS41o0IwQDAPBgNVHRMBAf8EBTADAQH/
MB0GA1UdDgQWBBSskRBTM72+aEH/pwyp5frq5eWKoTAOBgNVHQ8BAf8EBAMCAQYw
CgYIKoZIzj0EAwMDaAAwZQIwQgFGnByvsiVbpTKwSga0kP0e8EeDS4+sQmTvb7vn
53O5+FRXgeLhpJ06ysC5PrOyAjEAp5U4xDgEgllF7En3VcE3iexZZtKeYnpqtijV
oyFraWVIyd/dganmrduC1bmTBGwD
-----END CERTIFICATE-----`;

/** How long a registration challenge stays valid. */
const CHALLENGE_TTL_MS = 5 * 60_000;
/** The AAGUID of production App Attest keys (the app's entitlement is "production"). */
const AAGUID_PRODUCTION = Buffer.concat([Buffer.from('appattest'), Buffer.alloc(7)]);
/** OID 1.2.840.113635.100.8.2 (Apple's nonce extension), DER-encoded with its tag and length. */
const NONCE_OID = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x63, 0x64, 0x08, 0x02]);

const attestationRefused = () =>
  new HttpError(400, 'attestation_failed', "We couldn't confirm this device. Update the app and try again.");

/** GET /attest/challenge: a one-time challenge for registering an App Attest key. */
export async function issueChallenge(ctx: Ctx, user: UserRow): Promise<string> {
  const challenge = randomBytes(32).toString('base64url');
  await ctx.db.insert(attestChallenges).values({
    challengeHash: sha256hex(challenge),
    userId: user.id,
    expiresAt: new Date(ctx.clock.now().getTime() + CHALLENGE_TTL_MS),
  });
  return challenge;
}

/** Forget expired challenges (run with the other cleanup jobs). */
export async function pruneAttestChallenges(ctx: Ctx): Promise<void> {
  await ctx.db.delete(attestChallenges).where(lt(attestChallenges.expiresAt, ctx.clock.now()));
}

type AuthData = { rpIdHash: Buffer; counter: number; aaguid?: Buffer; credentialId?: Buffer };

function parseAuthData(data: Buffer, attested: boolean): AuthData {
  if (data.length < 37) throw new Error('authenticator data too short');
  const out: AuthData = { rpIdHash: data.subarray(0, 32), counter: data.readUInt32BE(33) };
  if (attested) {
    if (data.length < 55) throw new Error('attested data too short');
    out.aaguid = data.subarray(37, 53);
    const len = data.readUInt16BE(53);
    out.credentialId = data.subarray(55, 55 + len);
    if (out.credentialId.length !== len) throw new Error('credential id cut off');
  }
  return out;
}

/** DER length at `i` (definite form): [length, bytes the length field took]. */
function derLength(buf: Buffer, i: number): [number, number] {
  const first = buf[i];
  if (first === undefined) throw new Error('DER cut off');
  if (first < 0x80) return [first, 1];
  const n = first & 0x7f;
  if (n < 1 || n > 3) throw new Error('bad DER length');
  let len = 0;
  for (let k = 1; k <= n; k++) len = (len << 8) | (buf[i + k] ?? 0);
  return [len, 1 + n];
}

/** Read one DER element with tag `tag` at `i`: its contents and the index after it. */
function derRead(buf: Buffer, i: number, tag: number): [Buffer, number] {
  if (buf[i] !== tag) throw new Error(`expected DER tag ${tag}`);
  const [len, took] = derLength(buf, i + 1);
  const start = i + 1 + took;
  if (start + len > buf.length) throw new Error('DER cut off');
  return [buf.subarray(start, start + len), start + len];
}

/**
 * The 32-byte nonce in Apple's extension of the credential certificate. The extension is
 * SEQUENCE { OID, OCTET STRING { SEQUENCE { [1] { OCTET STRING nonce } } } }.
 */
export function appleNonce(certDer: Buffer): Buffer {
  const at = certDer.indexOf(NONCE_OID);
  if (at < 0) throw new Error('nonce extension missing');
  let i = at + NONCE_OID.length;
  if (certDer[i] === 0x01) i = derRead(certDer, i, 0x01)[1]; // an optional "critical" BOOLEAN
  const [wrapped] = derRead(certDer, i, 0x04);
  const [seq] = derRead(wrapped, 0, 0x30);
  const [tagged] = derRead(seq, 0, 0xa1);
  const [nonce] = derRead(tagged, 0, 0x04);
  if (nonce.length !== 32) throw new Error('nonce has the wrong length');
  return nonce;
}

/** The uncompressed EC point of a P-256 public key (what Apple hashes into the key id). */
function ecPoint(cert: X509Certificate): Buffer {
  const jwk = cert.publicKey.export({ format: 'jwk' });
  if (!jwk.x || !jwk.y) throw new Error('not an EC key');
  return Buffer.concat([Buffer.from([0x04]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
}

const attestationObject = z.object({
  fmt: z.literal('apple-appattest'),
  attStmt: z.object({ x5c: z.array(z.instanceof(Uint8Array)).min(2), receipt: z.instanceof(Uint8Array).optional() }),
  authData: z.instanceof(Uint8Array),
});

/**
 * POST /attest/ios: check Apple's attestation of a new key, following Apple's "Validating apps that
 * connect to your server", and store the key for the player. `challenge` must be one this player got
 * from GET /attest/challenge (used once).
 */
export async function registerIosKey(
  ctx: Ctx,
  user: UserRow,
  body: { keyId: string; attestation: string; challenge: string },
): Promise<void> {
  // The challenge is used up whatever happens next.
  const [claimed] = await ctx.db
    .delete(attestChallenges)
    .where(
      and(
        eq(attestChallenges.challengeHash, sha256hex(body.challenge)),
        eq(attestChallenges.userId, user.id),
        gt(attestChallenges.expiresAt, ctx.clock.now()),
      ),
    )
    .returning({ challengeHash: attestChallenges.challengeHash });
  if (!claimed) throw attestationRefused();

  let publicKey: string;
  try {
    publicKey = verifyAttestation(ctx, body);
  } catch (err) {
    logger.warn({ err, userId: user.id }, 'App Attest attestation refused');
    throw attestationRefused();
  }

  // A key id is the hash of a key made on this device; one player owns it.
  const [existing] = await ctx.db.select().from(appAttestKeys).where(eq(appAttestKeys.keyId, body.keyId));
  if (existing && existing.userId !== user.id) throw attestationRefused();
  if (existing) return;
  await ctx.db.insert(appAttestKeys).values({ keyId: body.keyId, userId: user.id, publicKey, counter: 0 }).onConflictDoNothing();
}

/** The attestation's checks (Apple's steps 1–9). Returns the key's public key (SPKI DER, base64). */
function verifyAttestation(ctx: Ctx, body: { keyId: string; attestation: string; challenge: string }): string {
  const obj = attestationObject.parse(decodeCbor(Buffer.from(body.attestation, 'base64')));
  const [credDer, interDer] = obj.attStmt.x5c.map((c) => Buffer.from(c));
  const cred = new X509Certificate(credDer!);
  const inter = new X509Certificate(interDer!);
  const root = new X509Certificate(ctx.attestation.appleRootPem);

  // 1. The chain leads to Apple's App Attestation root, and every certificate is in date.
  const now = ctx.clock.now();
  for (const c of [cred, inter, root]) {
    if (new Date(c.validFrom) > now || new Date(c.validTo) < now) throw new Error('certificate out of date');
  }
  if (!cred.checkIssued(inter) || !cred.verify(inter.publicKey)) throw new Error('credential certificate not issued by the intermediate');
  if (!inter.checkIssued(root) || !inter.verify(root.publicKey)) throw new Error('intermediate not issued by the Apple root');

  // 2–4. nonce = SHA-256(authData ‖ SHA-256(challenge)) is what the certificate carries.
  const authData = Buffer.from(obj.authData);
  const nonce = sha256(Buffer.concat([authData, sha256(body.challenge)]));
  if (!appleNonce(credDer!).equals(nonce)) throw new Error('nonce mismatch');

  // 5. The key id is the SHA-256 of the key's public point.
  const keyId = Buffer.from(body.keyId, 'base64');
  if (!sha256(ecPoint(cred)).equals(keyId)) throw new Error('key id mismatch');

  // 6–9. Our app, a new key (counter 0), a production key, and the same key id.
  const auth = parseAuthData(authData, true);
  if (!auth.rpIdHash.equals(sha256(ctx.env.IOS_APP_ID))) throw new Error('app id mismatch');
  if (auth.counter !== 0) throw new Error('counter not 0');
  if (!auth.aaguid?.equals(AAGUID_PRODUCTION)) throw new Error('not a production App Attest key');
  if (!auth.credentialId?.equals(keyId)) throw new Error('credential id mismatch');

  return cred.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
}

const assertionObject = z.object({ signature: z.instanceof(Uint8Array), authenticatorData: z.instanceof(Uint8Array) });

/**
 * An upload's assertion: signed by the player's registered key over SHA-256(authenticatorData ‖
 * SHA-256(requestHash)), for our app, with a counter above the last one seen.
 */
async function checkIosAssertion(ctx: Ctx, user: UserRow, keyId: string, assertion: string, requestHash: string): Promise<boolean> {
  const [key] = await ctx.db.select().from(appAttestKeys).where(eq(appAttestKeys.keyId, keyId));
  if (!key || key.userId !== user.id) {
    logger.warn({ userId: user.id, known: !!key }, 'App Attest assertion with a key this player did not register');
    return false;
  }
  const obj = assertionObject.parse(decodeCbor(Buffer.from(assertion, 'base64')));
  const authData = Buffer.from(obj.authenticatorData);
  const nonce = sha256(Buffer.concat([authData, sha256(requestHash)]));
  const publicKey = createPublicKey({ key: Buffer.from(key.publicKey, 'base64'), format: 'der', type: 'spki' });
  if (!verifySignature('sha256', nonce, publicKey, Buffer.from(obj.signature))) return false;

  const auth = parseAuthData(authData, false);
  if (!auth.rpIdHash.equals(sha256(ctx.env.IOS_APP_ID))) return false;
  // Only a higher counter moves it on, atomically: a replayed assertion finds nothing to update.
  const moved = await ctx.db
    .update(appAttestKeys)
    .set({ counter: auth.counter })
    .where(and(eq(appAttestKeys.keyId, keyId), lt(appAttestKeys.counter, auth.counter)))
    .returning({ keyId: appAttestKeys.keyId });
  return moved.length > 0;
}
