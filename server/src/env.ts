import { z } from 'zod';

import { attestationModes } from './domain/enums';
import { isTotpSecret } from './lib/totp';

const optional = z
  .string()
  .optional()
  .transform((v) => (v ? v : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  PUBLIC_BASE_URL: z.string().default('http://localhost:4000'),
  DATABASE_URL: optional,
  /** Folder for PGlite data and uploaded photos. Relative paths are resolved from server/. */
  DATA_DIR: z.string().default('./data'),
  JWT_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().positive().default(15 * 60),
  FILE_URL_SECRET: z.string().min(32),
  APPLE_BUNDLE_ID: z.string().default('com.eyespeeled.app'),
  /**
   * Sign in with Apple key (developer.apple.com → Keys), used to revoke a user's Apple token when
   * they delete their account. All three or none; without them revocation is skipped with a warning.
   */
  APPLE_TEAM_ID: optional,
  APPLE_KEY_ID: optional,
  /** The .p8 file's contents; newlines may be written as \n. */
  APPLE_PRIVATE_KEY: optional,
  GOOGLE_WEB_CLIENT_ID: optional,
  AUTH_DEV_LOGIN: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  /** Photos are checked by Claude when set; without it a random stub judges them (dev only). */
  ANTHROPIC_API_KEY: optional,
  VERIFY_MODEL: z.string().default('claude-haiku-5-5'),
  /** Fills in word translations in the admin panel (Words → Auto-translate). Needs ANTHROPIC_API_KEY. */
  TRANSLATE_MODEL: z.string().default('claude-opus-5-5'),
  /** Default pass threshold for Claude's confidence; a word's own minConfidence wins. */
  VERIFY_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.7),
  /**
   * Photo checks (Claude calls) allowed per game day across all players. A safety net against cost
   * abuse with many accounts; when it's reached, uploads get a 429 and an error is logged.
   */
  VERIFY_DAILY_BUDGET: z.coerce.number().int().positive().default(5000),
  /** How long POST /submissions waits for a verdict before answering 'pending'. */
  VERIFY_SYNC_WAIT_MS: z.coerce.number().int().min(0).default(8000),
  REVENUECAT_SECRET_KEY: optional,
  REVENUECAT_WEBHOOK_AUTH: optional,
  ADMIN_TOKEN: optional,
  /**
   * The admin panel's second factor: a base32 secret for an authenticator app (npm run admin:totp makes
   * one). When set, signing in needs ADMIN_TOKEN plus a current code, and the bare token stops working.
   */
  ADMIN_TOTP_SECRET: optional.refine((v) => !v || isTotpSecret(v), 'not a base32 secret of 16+ characters (use npm run admin:totp)'),
  /** Built admin panel, served at /admin-panel. Relative paths are resolved from server/. */
  ADMIN_PANEL_DIR: z.string().default('admin/dist'),
  /** In the first week of each month, plan next month's words automatically (empty days only). */
  AUTO_SCHEDULE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  MIN_APP_VERSION: optional,
  /**
   * Photo uploads must prove they come from the real app on a real device (services/attestation.ts):
   * `off` doesn't check, `log` records the result on the submission (and flags finds whose proof failed),
   * `enforce` refuses uploads that aren't verified.
   */
  ATTESTATION_MODE: z.enum(attestationModes).default('log'),
  /** Google service-account key (the JSON file, base64) for decoding Play Integrity tokens. */
  PLAY_INTEGRITY_SA_JSON: optional,
  ANDROID_PACKAGE: z.string().default('com.eyespeeled.app'),
  /** "<Team ID>.<bundle id>": App Attest keys are bound to it. */
  IOS_APP_ID: z.string().default('PYZMZT25RA.com.eyespeeled.app'),
  /**
   * Report alert emails (new reports, and reports close to Apple's 24-hour deadline). All three or none:
   * SMTP_URL like smtps://user:app-password@smtp.gmail.com:465, MAIL_FROM the sender address,
   * REPORT_ALERT_TO one or more comma-separated recipients. Without them no alerts are sent.
   */
  SMTP_URL: optional,
  MAIL_FROM: optional,
  REPORT_ALERT_TO: optional,
  /** Expo access token, only needed when "enhanced push security" is on for the Expo project. */
  EXPO_ACCESS_TOKEN: optional,
  /** Send push notifications (the daily one, friend requests, reactions...). Off in tests. */
  PUSH_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  /**
   * Express `trust proxy` setting, needed behind a load balancer so rate limits see the client's IP.
   * A hop count ("1"), "true", or a list of subnets. Empty = don't trust proxy headers.
   */
  TRUST_PROXY: optional,
});

/** Placeholder values from .env.example contain this; they must never reach production. */
const PLACEHOLDER = 'change-me';
/** Shared secrets that guard admin rights or Premium grants must not be guessable. */
const MIN_SECRET_LENGTH = 32;

/** Settings that fail silently in production (random verdicts, guessable tokens), so refuse to start. */
function productionProblems(env: z.infer<typeof schema>): string[] {
  const problems: string[] = [];
  if (!env.ANTHROPIC_API_KEY) problems.push('ANTHROPIC_API_KEY: required (without it photos are judged at random)');
  if (!env.REVENUECAT_SECRET_KEY) problems.push('REVENUECAT_SECRET_KEY: required (Premium restores fail without it)');
  if (!env.REVENUECAT_WEBHOOK_AUTH) problems.push('REVENUECAT_WEBHOOK_AUTH: required');
  if (env.ATTESTATION_MODE === 'enforce' && !env.PLAY_INTEGRITY_SA_JSON) {
    problems.push('PLAY_INTEGRITY_SA_JSON: required with ATTESTATION_MODE=enforce (no Android upload could pass)');
  }
  const secrets = ['JWT_SECRET', 'FILE_URL_SECRET', 'ANTHROPIC_API_KEY', 'ADMIN_TOKEN', 'REVENUECAT_WEBHOOK_AUTH'] as const;
  for (const key of secrets) {
    if (env[key]?.includes(PLACEHOLDER)) problems.push(`${key}: still the placeholder from .env.example`);
  }
  for (const key of ['ADMIN_TOKEN', 'REVENUECAT_WEBHOOK_AUTH'] as const) {
    const value = env[key];
    if (value && value.length < MIN_SECRET_LENGTH) {
      problems.push(`${key}: at least ${MIN_SECRET_LENGTH} characters (use openssl rand -hex 32)`);
    }
  }
  return problems;
}

export type Env = z.infer<typeof schema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  // An empty variable means "not set", so defaults apply. deploy/docker-compose.yml passes every
  // setting the api reads, empty when deploy/.env leaves it out.
  const given = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  const parsed = schema.safeParse(given);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${issues}\nCopy server/.env.example to server/.env and fill it in.`);
  }
  const env = parsed.data;
  const mail = [env.SMTP_URL, env.MAIL_FROM, env.REPORT_ALERT_TO].filter(Boolean).length;
  if (mail !== 0 && mail !== 3) throw new Error('Invalid environment: set all of SMTP_URL, MAIL_FROM and REPORT_ALERT_TO, or none.');
  if (env.NODE_ENV === 'production') {
    const problems = productionProblems(env);
    if (problems.length) {
      throw new Error(`Invalid production environment:\n${problems.map((p) => `  ${p}`).join('\n')}`);
    }
    // Dev login must never be reachable in production.
    env.AUTH_DEV_LOGIN = false;
  }
  return env;
}
