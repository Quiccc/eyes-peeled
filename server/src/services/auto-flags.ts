import { and, eq } from 'drizzle-orm';

import type { Ctx } from '../context';
import { reports } from '../db/schema';
import type { AttestationResult, PhotoSource } from '../domain/enums';
import { logger } from '../lib/logger';
import { isForeignKeyViolation } from '../lib/sql';
import type { Verdict } from './verifier';

/**
 * Finds that passed but look suspicious go to the admins' Moderation inbox (the Auto tab) as an
 * `auto_flag` report with no reporter. Flag only: the find keeps its points until an admin decides.
 */

/** A pass this close above its threshold is borderline. */
export const BORDERLINE_MARGIN = 0.1;

const SOURCE_LABELS: Partial<Record<PhotoSource, string>> = {
  screen: 'a photo of a screen',
  print: 'a photo of a print or drawing',
  internet_or_stock: 'a downloaded or stock image',
  edited: 'an edited picture',
};

/** Why a passed find looks suspicious (empty: it doesn't). English, for admins only. */
export function suspicions(verdict: Verdict, threshold: number, attestation: AttestationResult | null): string[] {
  const why: string[] = [];
  const looksLike = verdict.source && SOURCE_LABELS[verdict.source];
  if (looksLike) why.push(`Claude says it looks like ${looksLike}${verdict.sourceReason ? `: ${verdict.sourceReason}` : ''}`);
  if (verdict.confidence !== null && verdict.confidence < threshold + BORDERLINE_MARGIN) {
    why.push(`Borderline pass: confidence ${verdict.confidence.toFixed(2)}, threshold ${threshold.toFixed(2)}`);
  }
  // 'missing' isn't flagged: older builds send nothing, and ATTESTATION_MODE=enforce refuses those uploads.
  if (attestation === 'failed') why.push('Device check failed: the upload did not prove it came from the app on a real device');
  if (attestation === 'verified_weak') {
    why.push(
      'Weak device check: the Android phone passed only the basic check (not the hardware-backed one, which rooted phones can fake), or an unknown app could record or control the screen',
    );
  }
  return why;
}

/** File an auto flag about a valid find, unless it already has an open one. */
export async function flagFind(ctx: Ctx, submissionId: string, why: string[]): Promise<void> {
  if (!why.length) return;
  const [open] = await ctx.db
    .select({ id: reports.id })
    .from(reports)
    .where(and(eq(reports.submissionId, submissionId), eq(reports.reason, 'auto_flag'), eq(reports.status, 'open')));
  if (open) return;
  try {
    await ctx.db.insert(reports).values({
      reporterId: null,
      submissionId,
      reason: 'auto_flag',
      note: `Auto: ${why.join('; ')}`.slice(0, 500),
      createdAt: ctx.clock.now(),
    });
    logger.info({ submissionId, why }, 'find flagged for review');
  } catch (e) {
    // The photo was deleted meanwhile (account deletion): nothing to review.
    if (!isForeignKeyViolation(e)) throw e;
  }
}
