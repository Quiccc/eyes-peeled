import { createHmac, randomBytes } from 'node:crypto';

/**
 * Time-based one-time codes (RFC 6238: SHA-1, 30 s steps, 6 digits), the kind every authenticator app
 * makes. Used as the admin panel's second factor (security-report.md F26).
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SEC = 30;

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error('Not base32');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** A new random secret (160 bits, as RFC 4226 recommends), base32 for authenticator apps. */
export const newTotpSecret = () => base32Encode(randomBytes(20));

/** Whether a string is a usable secret: base32 and at least 80 bits. */
export function isTotpSecret(secret: string): boolean {
  try {
    return base32Decode(secret).length >= 10;
  } catch {
    return false;
  }
}

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const bin = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(bin % 1_000_000).padStart(6, '0');
}

export const totpStep = (now: Date) => Math.floor(now.getTime() / 1000 / STEP_SEC);

/**
 * The time step a code is valid for (now, or one step either side for clock drift), or null. The
 * caller must refuse a step that was already used, so a code seen once can't be used again.
 */
export function matchTotp(secret: string, code: string, now: Date): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = totpStep(now);
  for (const step of [current, current - 1, current + 1]) {
    if (totpCode(secret, step) === code) return step;
  }
  return null;
}

/** The link an authenticator app reads from a QR code. */
export function totpUri(secret: string, label: string, issuer: string): string {
  const name = encodeURIComponent(`${issuer}:${label}`);
  return `otpauth://totp/${name}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SEC}`;
}
