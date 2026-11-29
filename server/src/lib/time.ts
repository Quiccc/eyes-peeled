import type { Clock } from './clock';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/**
 * The game day starts at this hour (UTC) for everyone. Game day `D` runs from D 12:00 UTC to D+1 12:00 UTC, which
 * lands in daytime for most players (Europe midday, the Americas morning, Asia evening). Keep in step with
 * DAY_START_HOUR_UTC in server/admin/src/hooks.ts and mobile/src/api/mock/state.ts.
 */
export const DAY_START_HOUR_UTC = 12;
const OFFSET_MS = DAY_START_HOUR_UTC * HOUR_MS;

/** YYYY-MM-DD of the UTC calendar day containing `at`. */
export const utcDate = (at: Date) => at.toISOString().slice(0, 10);

/** YYYY-MM-DD of the game day containing `at`. */
export const gameDate = (at: Date) => utcDate(new Date(at.getTime() - OFFSET_MS));

/** Today's game date by the context clock (tests move it). */
export const todayGame = (clock: Clock) => gameDate(clock.now());

/** The instant the game day containing `at` started. */
export const dayStart = (at: Date) =>
  new Date(Math.floor((at.getTime() - OFFSET_MS) / DAY_MS) * DAY_MS + OFFSET_MS);

export const nextDayStart = (at: Date) => new Date(dayStart(at).getTime() + DAY_MS);

/** YYYY-MM of the game month containing `at` (the month of its game date). */
export const gameMonth = (at: Date) => gameDate(at).slice(0, 7);

/** The instant the game month containing `at` started: 12:00 UTC on the 1st. */
export const monthStart = (at: Date) => {
  const shifted = new Date(at.getTime() - OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1) + OFFSET_MS);
};

export const nextMonthStart = (at: Date) => {
  const shifted = new Date(at.getTime() - OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 1) + OFFSET_MS);
};

const parseDate = (isoDate: string) => Date.parse(`${isoDate}T00:00:00Z`);

export const addDays = (isoDate: string, days: number) => utcDate(new Date(parseDate(isoDate) + days * DAY_MS));

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export const daysBetween = (a: string, b: string) => Math.round((parseDate(b) - parseDate(a)) / DAY_MS);
