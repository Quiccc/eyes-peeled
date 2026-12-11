import { z } from 'zod';

import type { HttpError } from './errors';

/** The canonical 8-4-4-4-12 shape. Anything else would make Postgres reject the uuid column with a 500. */
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_SHAPE.test(v);

/**
 * An id from a path or body that must name an existing row. Anything that isn't id-shaped can't
 * exist, so it gets the same error as an unknown id (usually a 404) instead of a validation error.
 */
export function existingId(v: unknown, missing: () => HttpError): string {
  if (!isUuid(v)) throw missing();
  return v;
}

/** YYYY-MM */
export const zMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must look like 2026-12.');

/** YYYY-MM-DD, and a day that exists (2026-02-31 would crash the date math). */
export const zIsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must look like 2026-12-01.')
  .refine((d) => {
    const parsed = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
  }, 'That date does not exist.');

/**
 * Control characters (NUL makes Postgres refuse the row), bidi overrides and zero-width characters,
 * which let a name pose as something else. Removed from free text a player can type.
 */
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

export const cleanText = (v: string) => v.replace(UNSAFE_CHARS, '').replace(/\s+/g, ' ').trim();

/** Free text from a player: unsafe characters removed, then trimmed and capped. */
export const zCleanText = (max: number) => z.string().max(1000).transform((v) => cleanText(v).slice(0, max));

/**
 * An optional note a player adds to a report: unicode-normalized, unsafe characters removed, at most
 * `max` characters after cleaning (longer is a 400). Empty means no note (null).
 */
export const zNote = (max = 500) =>
  z
    .string()
    .max(4 * max)
    // Line breaks become spaces first, so cleanText doesn't glue the words on either side together.
    .transform((v) => cleanText(v.normalize('NFC').replace(/\s+/g, ' ')))
    .pipe(z.string().max(max, `Keep the note under ${max} characters.`))
    .transform((v) => v || null)
    .optional();
