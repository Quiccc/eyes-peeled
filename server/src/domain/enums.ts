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

/** Why a photo didn't count. English text in src/i18n/messages.ts (SUBMISSION_MESSAGES). */
export const submissionMessages = ['not_spotted', 'check_failed', 'already_found', 'duplicate_photo'] as const;
export type SubmissionMessage = (typeof submissionMessages)[number];

/** Emoji reactions on a friend's find, stored by key. */
export const reactionKinds = ['fire', 'eyes', 'laugh', 'wow', 'clap'] as const satisfies readonly ReactionKind[];

/** `wrong_result`: a player says the photo checker got their own photo wrong. */
export const reportReasons = ['inappropriate', 'spam', 'cheating', 'other', 'wrong_result'] as const;
export type ReportReason = (typeof reportReasons)[number];

export const reportStatuses = ['open', 'resolved'] as const;
export type ReportStatus = (typeof reportStatuses)[number];

/** Sort comparator: easy → expert. */
export const byDifficulty = (a: { difficulty: Difficulty }, b: { difficulty: Difficulty }) =>
  difficulties.indexOf(a.difficulty) - difficulties.indexOf(b.difficulty);
