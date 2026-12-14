import type { Db } from './db/client';
import type { Env } from './env';
import type { Clock } from './lib/clock';
import type { Mailer } from './lib/mailer';
import type { PlayIntegrityDecoder } from './services/attestation';
import type { ImageNormalizer } from './services/images';
import type { PushSender } from './services/push-sender';
import type { VerificationQueue } from './services/queue';
import type { Storage } from './services/storage';
import type { Verifier } from './services/verifier';
import type { WordTranslator } from './services/word-translator';

/** Everything route handlers and services need. Built once in index.ts (or per test). */
export type Ctx = {
  db: Db;
  env: Env;
  clock: Clock;
  storage: Storage;
  /** Re-encodes uploads (photos, avatars) before anything else sees them; tests pass them through. */
  images: ImageNormalizer;
  verifier: Verifier;
  /**
   * Upload attestation (services/attestation.ts). `playIntegrity` is null without PLAY_INTEGRITY_SA_JSON;
   * `appleRootPem` is Apple's App Attest root (tests pass their own).
   */
  attestation: { playIntegrity: PlayIntegrityDecoder | null; appleRootPem: string };
  queue: VerificationQueue;
  /** Expo's push service; tests record what would be sent. */
  push: PushSender;
  /** Null without ANTHROPIC_API_KEY: words are then translated by hand in the admin panel. */
  translator: WordTranslator | null;
  /** Null when email isn't set up (no SMTP_URL / MAIL_FROM): report alerts are then skipped. */
  mailer: Mailer | null;
};
