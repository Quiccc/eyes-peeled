import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import type { WordTranslations } from '../dto/admin';

import {
  attestationResults,
  bugReportStatuses,
  difficulties,
  photoSources,
  reactionKinds,
  reportReasons,
  reportStatuses,
  reviewDecisions,
  submissionMessages,
  submissionStatuses,
} from '../domain/enums';

export type { WordTranslations };

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: text('provider', { enum: ['apple', 'google', 'dev'] }).notNull(),
    providerSub: text('provider_sub').notNull(),
    username: text('username'),
    /** When the username was last changed (not when it was first picked); renames are limited. */
    usernameChangedAt: timestamp('username_changed_at', { withTimezone: true }),
    displayName: text('display_name'),
    /** The profile picture the player uploaded (storage key); null shows their initial. */
    avatarKey: text('avatar_key'),
    isPremium: boolean('is_premium').notNull().default(false),
    /**
     * The player's RevenueCat customer id. Random and only ever sent to the player themself: the public
     * RevenueCat key can read any customer it can name, and player ids are public. Accounts that bought
     * before this existed have a RevenueCat customer under their user id too (see services/revenuecat.ts).
     */
    billingId: uuid('billing_id').notNull().defaultRandom(),
    bannedAt: timestamp('banned_at', { withTimezone: true }),
    /** The IANA time zone the app last sent (X-Time-Zone); null until a version that sends it signs in. */
    timeZone: text('time_zone'),
    /** The release wave the player plays in (domain/waves.ts). */
    wave: smallint('wave').notNull().default(12),
    /**
     * A wave change waiting for the player's next game day (services/player-day.ts): it takes over from game
     * date `pendingFrom`, so nobody plays a date twice or skips ahead.
     */
    pendingWave: smallint('pending_wave'),
    pendingFrom: date('pending_from', { mode: 'string' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('users_provider_sub_idx').on(t.provider, t.providerSub),
    uniqueIndex('users_username_idx').on(t.username),
    uniqueIndex('users_billing_id_idx').on(t.billingId),
  ],
);

/**
 * Usernames given up by a rename or account deletion. Nobody else may take one for a while, so invite
 * links already shared (eyespeeled.app/add/<username>) can't be taken over. The old owner may take it back.
 */
export const usernameHolds = pgTable('username_holds', {
  username: text('username').primaryKey(),
  /** Who gave it up; null once that account is deleted. */
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  releasedAt: timestamp('released_at', { withTimezone: true }).notNull().defaultNow(),
});

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    /** Every token rotated from the same sign-in shares this; reusing an old one revokes them all. */
    familyId: uuid('family_id').notNull().defaultRandom(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('refresh_tokens_hash_idx').on(t.tokenHash)],
);


export const words = pgTable(
  'words',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** The object to find, in English: what Claude looks for in the photo and what English players see */
    label: text('label').notNull(),
    /** What players see in other languages; a missing language shows `label`. See lib/words.ts. */
    translations: jsonb('translations').$type<WordTranslations>().notNull().default({}),
    difficulty: text('difficulty', { enum: difficulties }).notNull(),
    /** Retired words stay for history but are never scheduled again. */
    enabled: boolean('enabled').notNull().default(true),
    /** Per-word pass threshold; null = VERIFY_MIN_CONFIDENCE. */
    minConfidence: real('min_confidence'),
  },
  (t) => [uniqueIndex('words_label_difficulty_idx').on(t.label, t.difficulty)],
);

/**
 * The month's word groups, planned in the admin panel (Schedule page): one group of 4 words per slot, a slot
 * per day of the month. Every release wave plays every slot once a month, in its own order (domain/waves.ts).
 */
export const monthGroups = pgTable(
  'month_groups',
  {
    /** YYYY-MM */
    month: text('month').notNull(),
    /** 1..days in the month */
    slot: smallint('slot').notNull(),
    difficulty: text('difficulty', { enum: difficulties }).notNull(),
    wordId: uuid('word_id')
      .notNull()
      .references(() => words.id),
  },
  (t) => [primaryKey({ columns: [t.month, t.slot, t.difficulty] })],
);

/** A word as one wave plays it on one game date, made from month_groups when the wave first reaches the date. */
export const dailyWords = pgTable(
  'daily_words',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Game date, YYYY-MM-DD */
    date: date('date', { mode: 'string' }).notNull(),
    /** The release wave (domain/waves.ts) */
    wave: smallint('wave').notNull().default(12),
    difficulty: text('difficulty', { enum: difficulties }).notNull(),
    wordId: uuid('word_id')
      .notNull()
      .references(() => words.id),
  },
  (t) => [uniqueIndex('daily_words_date_wave_difficulty_idx').on(t.date, t.wave, t.difficulty)],
);

export const submissions = pgTable(
  'submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dailyWordId: uuid('daily_word_id')
      .notNull()
      .references(() => dailyWords.id),
    status: text('status', { enum: submissionStatuses }).notNull(),
    points: integer('points').notNull().default(0),
    /** Combo bonus this find added by linking to an adjacent trail node (see services/combos.ts). */
    comboPoints: integer('combo_points').notNull().default(0),
    rank: integer('rank'),
    confidence: real('confidence'),
    /** What the photo looks like by Claude's judgement (a live photo, a screen, a print...). Null: not checked, or older rows. */
    source: text('source', { enum: photoSources }),
    /** Did the upload prove it came from the real app on a real device? Null for older rows. */
    attestation: text('attestation', { enum: attestationResults }),
    /**
     * Why the photo didn't count, in English (logs, admin). Older rows have only this. Players get
     * `messageCode` translated into their language when the submission is read.
     */
    message: text('message'),
    messageCode: text('message_code', { enum: submissionMessages }),
    /** Null for exact duplicates: their photo is never stored. */
    imageKey: text('image_key'),
    imageSha256: text('image_sha256').notNull(),
    /** Server receipt time. This decides the score. */
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    /**
     * Hidden from everyone but its owner because several players reported it (services/moderation.ts).
     * Its points stay until an admin decides.
     */
    hiddenAt: timestamp('hidden_at', { withTimezone: true }),
  },
  (t) => [
    // At most one valid find per user per word.
    uniqueIndex('submissions_one_valid_idx').on(t.userId, t.dailyWordId).where(sql`${t.status} = 'valid'`),
    // At most one photo being checked per user per word, so parallel uploads can't skip the limits.
    uniqueIndex('submissions_one_pending_idx').on(t.userId, t.dailyWordId).where(sql`${t.status} = 'pending'`),
    index('submissions_word_status_idx').on(t.dailyWordId, t.status),
    index('submissions_user_received_idx').on(t.userId, t.receivedAt),
    index('submissions_sha_idx').on(t.imageSha256),
  ],
);

/** One reaction per friend per find; changing it overwrites the kind. */
export const submissionReactions = pgTable(
  'submission_reactions',
  {
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: reactionKinds }).notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.submissionId, t.userId] }), index('submission_reactions_user_idx').on(t.userId)],
);

export const friendRequests = pgTable(
  'friend_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fromId: uuid('from_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toId: uuid('to_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('friend_requests_pair_idx').on(t.fromId, t.toId)],
);

/** One row per friendship, stored with userA < userB. */
export const friendships = pgTable(
  'friendships',
  {
    userA: uuid('user_a')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userB: uuid('user_b')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userA, t.userB] }), check('friendships_order', sql`${t.userA} < ${t.userB}`)],
);

export const blocks = pgTable(
  'blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.blockerId, t.blockedId] })],
);

export const reports = pgTable(
  'reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reporterId: uuid('reporter_id').references(() => users.id, { onDelete: 'set null' }),
    submissionId: uuid('submission_id').references(() => submissions.id, { onDelete: 'set null' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason', { enum: reportReasons }).notNull(),
    /** What the reporter wrote (optional, at most 500 characters). Shown to admins only, as plain text. */
    note: text('note'),
    status: text('status', { enum: reportStatuses }).notNull().default('open'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    /** The admin's decision on a `wrong_result` report. */
    review: text('review', { enum: reviewDecisions }),
    /** When the new-report email included it. */
    alertedAt: timestamp('alerted_at', { withTimezone: true }),
    /** When the "still open, the 24-hour deadline is near" email included it. */
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('reports_status_created_idx').on(t.status, t.createdAt), index('reports_submission_idx').on(t.submissionId)],
);

/**
 * Bugs a player reports from the app (Profile, Report a bug). The device fields come from the app and are
 * shown to admins as plain text. The screenshot lives under the player's storage folder, so it goes with
 * the account; `screenshotKey` is cleared then too.
 */
export const bugReports = pgTable(
  'bug_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reporterId: uuid('reporter_id').references(() => users.id, { onDelete: 'set null' }),
    description: text('description').notNull(),
    screenshotKey: text('screenshot_key'),
    appVersion: text('app_version'),
    build: text('build'),
    platform: text('platform'),
    osVersion: text('os_version'),
    deviceModel: text('device_model'),
    locale: text('locale'),
    status: text('status', { enum: bugReportStatuses }).notNull().default('open'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    /** When the admin alert email included it. */
    alertedAt: timestamp('alerted_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('bug_reports_status_created_idx').on(t.status, t.createdAt), index('bug_reports_reporter_idx').on(t.reporterId)],
);

/** Expo push tokens, one row per device. The app removes a device's token on sign-out; a token stays with the account that registered it. */
export const pushTokens = pgTable(
  'push_tokens',
  {
    token: text('token').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    platform: text('platform', { enum: ['ios', 'android'] }).notNull(),
    /** The app's language when the token was registered; notifications are written in it. */
    locale: text('locale').notNull(),
    /** The device's IANA time zone, so reminders don't arrive at night. Null from app versions that don't send it. */
    timeZone: text('time_zone'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('push_tokens_user_idx').on(t.userId)],
);

/** Push notification settings. No row means everything is on. */
export const notificationPrefs = pgTable('notification_prefs', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  daily: boolean('daily').notNull().default(true),
  friendRequests: boolean('friend_requests').notNull().default(true),
  leaderboard: boolean('leaderboard').notNull().default(true),
  reactions: boolean('reactions').notNull().default(true),
  streak: boolean('streak').notNull().default(true),
  friendActivity: boolean('friend_activity').notNull().default(true),
});

/**
 * Pushes already sent, so each is sent at most once per key (e.g. one "passed you" per friend per day).
 * Pruned after a few days.
 */
export const pushLog = pgTable(
  'push_log',
  {
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    key: text('key').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.recipientId, t.kind, t.key] }), index('push_log_sent_idx').on(t.sentAt)],
);

/** Expo push tickets waiting for their receipt, which says whether the device still exists. */
export const pushTickets = pgTable(
  'push_tickets',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('push_tickets_created_idx').on(t.createdAt)],
);

/** Background jobs that must run once per period across restarts (e.g. the daily push, by game date). */
export const jobRuns = pgTable('job_runs', {
  name: text('name').primaryKey(),
  lastKey: text('last_key').notNull(),
});

/**
 * Sign in with Apple nonces already used, kept until the ID token they were in has expired. An Apple
 * ID token is accepted once: a copied sign-in request can't be replayed.
 */
export const usedNonces = pgTable(
  'used_nonces',
  {
    nonceHash: text('nonce_hash').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('used_nonces_expires_idx').on(t.expiresAt)],
);

/**
 * iOS App Attest keys (services/attestation.ts). Registered once per app install after Apple's attestation
 * checks out; each upload then carries an assertion signed with the key. `counter` only goes up, so an
 * assertion can't be replayed. A key belongs to the player who registered it.
 */
export const appAttestKeys = pgTable(
  'app_attest_keys',
  {
    keyId: text('key_id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The key's public key, SPKI DER, base64. */
    publicKey: text('public_key').notNull(),
    counter: integer('counter').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('app_attest_keys_user_idx').on(t.userId)],
);

/** One-time challenges for App Attest key registration (GET /attest/challenge), valid for 5 minutes. */
export const attestChallenges = pgTable(
  'attest_challenges',
  {
    challengeHash: text('challenge_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('attest_challenges_expires_idx').on(t.expiresAt)],
);

/** Admin panel sign-ins (ADMIN_TOKEN plus, when set up, an authenticator code). Only the hash is stored. */
export const adminSessions = pgTable('admin_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  tokenHash: text('token_hash').notNull().unique(),
  /** The client's IP when it signed in, for the audit log. */
  ip: text('ip'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/** Every change made through the admin API: who (session), what and when. */
export const adminActions = pgTable(
  'admin_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** null for a call made with the bare ADMIN_TOKEN (allowed only while no authenticator is set up). */
    sessionId: uuid('session_id').references(() => adminSessions.id, { onDelete: 'set null' }),
    ip: text('ip'),
    method: text('method').notNull(),
    path: text('path').notNull(),
    /** The request body, cut to a few KB. */
    body: jsonb('body'),
    status: integer('status').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('admin_actions_created_idx').on(t.createdAt)],
);

export type UserRow = typeof users.$inferSelect;
export type SubmissionRow = typeof submissions.$inferSelect;
export type WordRow = typeof words.$inferSelect;
