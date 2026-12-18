import { and, count, eq } from 'drizzle-orm';

import type { Difficulty } from '@shared/types';

import type { Ctx } from '../context';
import { dailyWords, submissions } from '../db/schema';
import type { PhotoSource, SubmissionMessage } from '../domain/enums';
import { SUBMISSION_MESSAGES, translate } from '../i18n/messages';
import { logger } from '../lib/logger';
import { isUniqueViolation } from '../lib/sql';
import { flagFind, suspicions } from './auto-flags';
import { creditCombo } from './combos';
import { invalidateStandings } from './leaderboard';
import { notifyAllFound, notifyPassed } from './passed';
import { dailyWordById } from './daily-words';
import { pointsFor } from './scoring';
import type { Verdict } from './verifier';

/** The verdict worker: runs the verifier on pending photos (through ctx.queue) and records the result. */

/**
 * The verdict message to store: its code (translated for each reader) plus the English text for the
 * logs and the admin panel.
 */
export function verdictMessage(code: SubmissionMessage, word: { label: string }) {
  return { messageCode: code, message: translate(SUBMISSION_MESSAGES[code], { word: word.label }, 'en') };
}

/** Reject a still-pending submission with a message for the player. */
async function markInvalid(ctx: Ctx, submissionId: string, word: { label: string }, verdict?: Verdict) {
  await ctx.db
    .update(submissions)
    .set({
      status: 'invalid',
      ...verdictMessage('not_spotted', word),
      ...(verdict && { confidence: verdict.confidence, source: verdict.source ?? null }),
      decidedAt: ctx.clock.now(),
    })
    .where(and(eq(submissions.id, submissionId), eq(submissions.status, 'pending')));
}

/** The verifier failed (outage, timeout). The photo wasn't judged, so it doesn't cost the player a try. */
async function markError(ctx: Ctx, submissionId: string, word: { label: string }) {
  const [old] = await ctx.db
    .select({ imageKey: submissions.imageKey })
    .from(submissions)
    .where(and(eq(submissions.id, submissionId), eq(submissions.status, 'pending')));
  const [row] = await ctx.db
    .update(submissions)
    .set({ status: 'error', ...verdictMessage('check_failed', word), imageKey: null, decidedAt: ctx.clock.now() })
    .where(and(eq(submissions.id, submissionId), eq(submissions.status, 'pending')))
    .returning({ id: submissions.id });
  // Nobody ever sees an unchecked photo, so don't keep it: failed uploads must not pile up on disk.
  if (row && old?.imageKey) await ctx.storage.delete(old.imageKey);
}

/**
 * Does the verdict count? The word's own threshold wins over VERIFY_MIN_CONFIDENCE.
 * A detection without a confidence passes.
 */
export function passes(verdict: Verdict, threshold: number) {
  return verdict.detected && (verdict.confidence ?? 1) >= threshold;
}

/**
 * Make a submission a valid find: points by when it was received, the next finder rank, and its combo
 * credit. Only from status `from` (another verdict may have got there first): false if it wasn't.
 * Throws a unique violation if the player already has a valid find for the word.
 */
export async function markValid(
  ctx: Ctx,
  sub: { id: string; userId: string; dailyWordId: string; receivedAt: Date },
  word: { date: string; wave: number; difficulty: Difficulty },
  from: 'pending' | 'invalid',
  extra: { confidence?: number | null; source?: PhotoSource | null } = {},
): Promise<boolean> {
  return ctx.db.transaction(async (tx) => {
    // Lock the word so concurrent verdicts get distinct ranks.
    await tx.select({ id: dailyWords.id }).from(dailyWords).where(eq(dailyWords.id, sub.dailyWordId)).for('update');
    const [before] = await tx
      .select({ n: count() })
      .from(submissions)
      .where(and(eq(submissions.dailyWordId, sub.dailyWordId), eq(submissions.status, 'valid')));
    const [row] = await tx
      .update(submissions)
      .set({
        status: 'valid',
        ...(extra.confidence !== undefined && { confidence: extra.confidence }),
        ...(extra.source !== undefined && { source: extra.source }),
        points: pointsFor(word.difficulty, sub.receivedAt, word.wave),
        rank: (before?.n ?? 0) + 1,
        message: null,
        messageCode: null,
        decidedAt: ctx.clock.now(),
      })
      .where(and(eq(submissions.id, sub.id), eq(submissions.status, from)))
      .returning({ id: submissions.id });
    if (!row) return false;
    await creditCombo(tx, sub.userId, word.date, sub.id);
    return true;
  });
}

/** Run the verifier on a pending submission and record the verdict. */
export async function decide(ctx: Ctx, submissionId: string, photo?: Buffer): Promise<void> {
  const [sub] = await ctx.db.select().from(submissions).where(eq(submissions.id, submissionId));
  if (!sub || sub.status !== 'pending') return;
  const word = await dailyWordById(ctx, sub.dailyWordId);
  if (!word) return;

  let verdict: Verdict;
  try {
    if (!photo && !sub.imageKey) throw new Error(`submission ${sub.id} has no stored photo`);
    const image = photo ?? (await ctx.storage.read(sub.imageKey!));
    verdict = await ctx.verifier.verify(image, word.label);
  } catch (e) {
    logger.error({ err: e, submissionId }, 'verifier failed');
    await markError(ctx, submissionId, word);
    return;
  }

  logger.info(
    {
      submissionId,
      word: word.label,
      detected: verdict.detected,
      confidence: verdict.confidence,
      reason: verdict.reason,
      source: verdict.source,
      sourceReason: verdict.sourceReason,
    },
    'verdict',
  );

  const threshold = word.minConfidence ?? ctx.env.VERIFY_MIN_CONFIDENCE;
  if (!passes(verdict, threshold)) {
    await markInvalid(ctx, submissionId, word, verdict);
    return;
  }

  try {
    if (!(await markValid(ctx, sub, word, 'pending', { confidence: verdict.confidence, source: verdict.source ?? null }))) return;
    invalidateStandings(ctx);
    // A find that passed but looks suspicious goes to the admins; it keeps its points meanwhile.
    await flagFind(ctx, submissionId, suspicions(verdict, threshold, sub.attestation)).catch((err: unknown) =>
      logger.error({ err, submissionId }, 'auto flag failed'),
    );
    // The find is saved; a failed push check must not undo or retry it.
    await notifyPassed(ctx, sub.userId, submissionId).catch((err: unknown) =>
      logger.error({ err, submissionId }, 'passed-you push failed'),
    );
    await notifyAllFound(ctx, sub.userId, word).catch((err: unknown) =>
      logger.error({ err, submissionId }, 'all-found push failed'),
    );
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // Already has a valid find for this word (shouldn't happen: new uploads are blocked while pending).
    await ctx.db
      .update(submissions)
      .set({ status: 'invalid', ...verdictMessage('already_found', word), decidedAt: ctx.clock.now() })
      .where(eq(submissions.id, submissionId));
  }
}

/** Re-queue submissions left 'pending' by a restart. Call once at startup. */
export async function requeuePending(ctx: Ctx): Promise<number> {
  const pending = await ctx.db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.status, 'pending'));
  for (const p of pending) void ctx.queue.run(p.id, () => decide(ctx, p.id));
  return pending.length;
}
