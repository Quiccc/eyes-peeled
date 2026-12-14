import type { Difficulty, ReactionKind } from '@shared/types';

/**
 * The fixed value sets of the game. The DB schema, request validation and the admin panel all use
 * these, so a new value is added in one place.
 */

/** Easiest first. Also the order words are shown in. */
export const difficulties = ['easy', 'medium', 'hard', 'expert'] as const satisfies readonly Difficulty[];

/**
 * 'error': the verifier couldn't be reached. It doesn't use up a try, and the player sees it as
 * invalid with a "try again" message. 'removed': hidden by moderation.
 */
export const submissionStatuses = ['pending', 'valid', 'invalid', 'error', 'removed'] as const;

/**
 * Why a photo didn't count. English text in src/i18n/messages.ts (SUBMISSION_MESSAGES).
 * 'rejected_on_review': the checker accepted it, but an admin overturned that after a wrong-result report.
 */
export const submissionMessages = ['not_spotted', 'check_failed', 'already_found', 'duplicate_photo', 'rejected_on_review'] as const;
export type SubmissionMessage = (typeof submissionMessages)[number];

/** Emoji reactions on a friend's find, stored by key. */
export const reactionKinds = ['fire', 'eyes', 'laugh', 'wow', 'clap'] as const satisfies readonly ReactionKind[];

/**
 * `wrong_result`: a player says the photo checker got their own photo wrong.
 * `offensive_name` / `offensive_picture`: about a player's username or profile picture.
 */
export const playerReportReasons = [
  'inappropriate',
  'spam',
  'cheating',
  'other',
  'wrong_result',
  'offensive_name',
  'offensive_picture',
] as const;

/**
 * Every report reason. `auto_flag` is filed by the server itself (services/auto-flags.ts) about a find
 * that passed but looks suspicious; its reporter is null, and players can't send it to POST /reports.
 */
export const reportReasons = [...playerReportReasons, 'auto_flag'] as const;
export type ReportReason = (typeof reportReasons)[number];

/** 'dismissed': looked at, nothing wrong. 'actioned': something was done (photo removed, ban, verdict changed...). */
export const reportStatuses = ['open', 'dismissed', 'actioned'] as const;
export type ReportStatus = (typeof reportStatuses)[number];

/** The Moderation page's tabs: disputed results, photo reports, and reports about a player's name or picture. */
export const reportKinds = ['all', 'disputed', 'photo', 'player', 'auto'] as const;
export type ReportKind = (typeof reportKinds)[number];

/** A bug report is open until an admin has read it and closes it. */
export const bugReportStatuses = ['open', 'closed'] as const;
export type BugReportStatus = (typeof bugReportStatuses)[number];

/** An admin's decision on a wrong-result report: accept the photo, reject it, or keep the checker's verdict. */
export const reviewDecisions = ['accept', 'reject', 'keep'] as const;
export type ReviewDecision = (typeof reviewDecisions)[number];

/** Sort comparator: easy → expert. */
export const byDifficulty = (a: { difficulty: Difficulty }, b: { difficulty: Difficulty }) =>
  difficulties.indexOf(a.difficulty) - difficulties.indexOf(b.difficulty);

/** The admin panel's player list filters. */
export const playerFilters = ['all', 'banned', 'premium', 'reported'] as const;
export type PlayerFilter = (typeof playerFilters)[number];

/** What a checked photo looks like, by Claude's judgement (services/claude-verifier.ts). Only `live` and `unsure` aren't suspicious. */
export const photoSources = ['live', 'screen', 'print', 'internet_or_stock', 'edited', 'unsure'] as const;
export type PhotoSource = (typeof photoSources)[number];

/**
 * Whether an upload proved it came from the real app on a real device (services/attestation.ts).
 * 'verified_weak': accepted, but an Android device that only passed Google's basic device check (not the
 * hardware-backed one, which rooted phones can fake), or one where an unknown app could capture or control
 * the screen. Finds with it go to the admins. 'missing': no attestation sent (old builds, scripts).
 * 'failed': sent but didn't verify.
 */
export const attestationResults = ['verified', 'verified_weak', 'missing', 'failed'] as const;
export type AttestationResult = (typeof attestationResults)[number];

/** Results an upload is accepted with under ATTESTATION_MODE=enforce. */
export const acceptedAttestations: readonly AttestationResult[] = ['verified', 'verified_weak'];

/** ATTESTATION_MODE: `log` records the result only; `enforce` refuses uploads that aren't verified. */
export const attestationModes = ['off', 'log', 'enforce'] as const;
