import { createHash, randomUUID } from 'node:crypto';

import { and, count, countDistinct, eq, gte, inArray, isNull, min, ne, or } from 'drizzle-orm';

import type { Daily, DailyWord, Submission } from '@shared/types';

import type { Ctx } from '../context';
import { submissions, type SubmissionRow, type UserRow } from '../db/schema';
import { acceptedAttestations } from '../domain/enums';
import { SUBMISSION_MESSAGES } from '../i18n/messages';
import { HttpError, notFound } from '../lib/errors';
import { logger } from '../lib/logger';
import { isUniqueViolation } from '../lib/sql';
import { toSubmission } from '../lib/present';
import { existingId } from '../lib/validation';
import { wordName } from '../lib/words';
import { dailyWordById, wordsForDate } from './daily-words';
import { MAX_POINTS } from './scoring';
import { checkUpload, parseUploadAttestation, requestHashFor } from './attestation';
import { playerDay } from './player-day';
import { decide } from './verification';

const DAY_MS = 86_400_000;
const MAX_ATTEMPTS_PER_WORD = 10;
/** Photos the verifier couldn't check, per player per game day (they don't use up tries). */
const MAX_FAILED_CHECKS_PER_DAY = 20;
/** Photos one player may have waiting for a verdict at once (across words). */
const MAX_PENDING_PER_USER = 2;
/** Longest edge kept after re-encoding; the app already sends at most this. */
const MAX_PHOTO_SIDE = 1280;
/** Photos waiting for a verdict across all players. Each holds its buffer (up to 3.75 MB) in memory. */
export const MAX_QUEUED_CHECKS = 50;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const wordGone = () => new HttpError(404, 'word_not_found', 'This word is no longer active.');
const stillPending = () =>
  new HttpError(409, 'submission_pending', "We're still checking your last photo for this word.");

// ---- GET /daily ---------------------------------------------------------------

export async function getDaily(ctx: Ctx, user: UserRow): Promise<Daily> {
  const day = await playerDay(ctx, user);
  // Just moved to a wave that hasn't reached the player's next date: words come at nextResetAt.
  if (day.waiting) return { date: day.date, nextResetAt: day.nextResetAt.toISOString(), words: [] };
  const all = await wordsForDate(ctx, day.date, day.wave);
  const visible = all.filter((w) => w.difficulty !== 'expert' || user.isPremium);
  const ids = visible.map((w) => w.dailyWordId);

  const found = await ctx.db
    .select({
      dailyWordId: submissions.dailyWordId,
      n: countDistinct(submissions.userId),
      firstAt: min(submissions.receivedAt),
    })
    .from(submissions)
    .where(and(inArray(submissions.dailyWordId, ids), eq(submissions.status, 'valid')))
    .groupBy(submissions.dailyWordId);
  const foundCount = new Map(found.map((f) => [f.dailyWordId, f.n]));
  const firstFoundAt = new Map(
    found.map((f) => [f.dailyWordId, f.firstAt ? new Date(f.firstAt).toISOString() : null]),
  );

  const mine = await ctx.db
    .select()
    .from(submissions)
    .where(
      and(
        eq(submissions.userId, user.id),
        inArray(submissions.dailyWordId, ids),
        inArray(submissions.status, ['valid', 'pending']),
      ),
    );

  const words: DailyWord[] = visible.map((w) => {
    const valid = mine.find((s) => s.dailyWordId === w.dailyWordId && s.status === 'valid');
    const pending = valid ? undefined : mine.find((s) => s.dailyWordId === w.dailyWordId && s.status === 'pending');
    const sub = valid ?? pending;
    return {
      id: w.dailyWordId,
      difficulty: w.difficulty,
      word: wordName(w),
      maxPoints: MAX_POINTS[w.difficulty],
      foundCount: foundCount.get(w.dailyWordId) ?? 0,
      firstFoundAt: firstFoundAt.get(w.dailyWordId) ?? null,
      status: valid ? 'found' : pending ? 'pending' : 'open',
      submission: sub ? toSubmission(sub, w, ctx.storage) : null,
    };
  });

  return { date: day.date, nextResetAt: day.nextResetAt.toISOString(), words };
}

// ---- POST /words/:wordId/submissions -----------------------------------------

export async function createSubmission(
  ctx: Ctx,
  user: UserRow,
  rawWordId: string,
  upload: Buffer,
  attestationField?: unknown,
): Promise<Submission> {
  // The receipt time decides the score, so take it before any slow work.
  const receivedAt = ctx.clock.now();
  const dailyWordId = existingId(rawWordId, wordGone);

  const day = await playerDay(ctx, user);
  if (day.waiting) throw wordGone();
  const today = await wordsForDate(ctx, day.date, day.wave);
  const word = today.find((w) => w.dailyWordId === dailyWordId);
  if (!word) throw wordGone();
  if (word.difficulty === 'expert' && !user.isPremium) {
    throw new HttpError(403, 'premium_required', 'The Premium word is part of Premium.');
  }

  const existing = await ctx.db
    .select({ status: submissions.status })
    .from(submissions)
    .where(and(eq(submissions.userId, user.id), eq(submissions.dailyWordId, dailyWordId)));
  if (existing.some((s) => s.status === 'valid')) {
    throw new HttpError(409, 'already_found', 'You already found this one today.');
  }
  if (existing.some((s) => s.status === 'pending')) throw stillPending();
  // Photos the verifier couldn't check (status 'error') don't use up a try.
  const tries = existing.filter((s) => s.status !== 'error').length;
  if (tries >= MAX_ATTEMPTS_PER_WORD) {
    throw new HttpError(
      429,
      'rate_limited',
      "That's {n} tries for this word today. New words arrive tomorrow around noon!",
      { n: MAX_ATTEMPTS_PER_WORD },
    );
  }

  // Failed checks don't use up a try, but they still cost a call and an upload: cap them per day.
  const [failed] = await ctx.db
    .select({ n: count() })
    .from(submissions)
    .where(and(eq(submissions.userId, user.id), eq(submissions.status, 'error'), gte(submissions.receivedAt, day.start)));
  if ((failed?.n ?? 0) >= MAX_FAILED_CHECKS_PER_DAY) {
    throw new HttpError(429, 'rate_limited', "We couldn't check your photos right now. Please try again later.");
  }

  // One player can't fill the shared queue: a couple of photos in flight at a time is plenty.
  const [inFlight] = await ctx.db
    .select({ n: count() })
    .from(submissions)
    .where(and(eq(submissions.userId, user.id), eq(submissions.status, 'pending')));
  if ((inFlight?.n ?? 0) >= MAX_PENDING_PER_USER) {
    throw new HttpError(429, 'rate_limited', 'Lots of photos are being checked right now. Try again in a minute.');
  }

  // A global daily budget for photo checks over the last 24 hours (duplicates never reach the verifier, so they don't count).
  const [checkedToday] = await ctx.db
    .select({ n: count() })
    .from(submissions)
    .where(
      and(
        gte(submissions.receivedAt, new Date(receivedAt.getTime() - DAY_MS)),
        or(isNull(submissions.messageCode), ne(submissions.messageCode, 'duplicate_photo')),
      ),
    );
  if ((checkedToday?.n ?? 0) >= ctx.env.VERIFY_DAILY_BUDGET) {
    logger.error({ budget: ctx.env.VERIFY_DAILY_BUDGET }, 'daily photo-check budget reached; uploads refused until the last 24 hours fall under it');
    throw new HttpError(429, 'rate_limited', "We couldn't check your photos right now. Please try again later.");
  }

  if (ctx.queue.size() >= MAX_QUEUED_CHECKS) {
    throw new HttpError(429, 'rate_limited', 'Lots of photos are being checked right now. Try again in a minute.');
  }

  // Did this exact photo come from the real app on a real device? Checked on the bytes as uploaded
  // (the app hashes what it sends), before any storage or Claude call.
  const attestation =
    ctx.env.ATTESTATION_MODE === 'off'
      ? null
      : await checkUpload(ctx, user, parseUploadAttestation(attestationField), requestHashFor(upload, dailyWordId));
  if (ctx.env.ATTESTATION_MODE === 'enforce' && !(attestation && acceptedAttestations.includes(attestation))) {
    logger.warn({ userId: user.id, attestation }, 'upload refused: attestation not verified');
    throw new HttpError(
      403,
      'attestation_failed',
      "We couldn't confirm this photo was taken in the Eyes Peeled app. Update the app and take the photo again.",
    );
  }

  // Only the re-encoded pixels are hashed, stored and checked: junk files are refused here, and
  // metadata never reaches the disk, Claude or other players.
  const photo = await ctx.images.normalize(upload, { maxSide: MAX_PHOTO_SIDE });
  const sha = createHash('sha256').update(photo).digest('hex');
  const id = randomUUID();

  // Exact re-uploads (your own or someone else's photo) never count, and aren't stored. That includes
  // photos a moderator removed. A photo the verifier couldn't check may be sent again.
  const [dupe] = await ctx.db
    .select({ n: count() })
    .from(submissions)
    .where(and(eq(submissions.imageSha256, sha), ne(submissions.status, 'error')));
  const isDupe = (dupe?.n ?? 0) > 0;

  const imageKey = isDupe ? null : `${user.id}/${id}.jpg`;
  if (imageKey) await ctx.storage.put(imageKey, photo);

  // The SELECT above can race with a parallel upload; submissions_one_pending_idx settles it.
  const [row] = await ctx.db
    .insert(submissions)
    .values({
      id,
      userId: user.id,
      dailyWordId,
      status: isDupe ? 'invalid' : 'pending',
      message: isDupe ? SUBMISSION_MESSAGES.duplicate_photo : null,
      messageCode: isDupe ? 'duplicate_photo' : null,
      imageKey,
      imageSha256: sha,
      attestation,
      receivedAt,
      decidedAt: isDupe ? receivedAt : null,
    })
    .returning()
    .catch(async (e: unknown) => {
      if (!isUniqueViolation(e)) throw e;
      if (imageKey) await ctx.storage.delete(imageKey);
      throw stillPending();
    });
  if (!row) throw new Error('insert failed');
  if (isDupe) return toSubmission(row, word, ctx.storage);

  // Verify in the background; answer with the verdict if it's quick, otherwise 'pending'.
  const done = ctx.queue.run(id, () => decide(ctx, id, photo));
  await Promise.race([done, sleep(ctx.env.VERIFY_SYNC_WAIT_MS)]);
  return getSubmissionFor(ctx, user, id);
}

// ---- GET /submissions/:id -------------------------------------------------------

export async function getSubmissionFor(ctx: Ctx, user: UserRow, id: string): Promise<Submission> {
  const row = await ownSubmission(ctx, user, id);
  const word = await dailyWordById(ctx, row.dailyWordId);
  if (!word) throw new Error(`daily word ${row.dailyWordId} is missing`);
  return toSubmission(row, word, ctx.storage);
}

async function ownSubmission(ctx: Ctx, user: UserRow, rawId: string): Promise<SubmissionRow> {
  const id = existingId(rawId, () => notFound('Submission not found.'));
  const [row] = await ctx.db
    .select()
    .from(submissions)
    .where(and(eq(submissions.id, id), eq(submissions.userId, user.id)));
  if (!row) throw notFound('Submission not found.');
  return row;
}
