import type { Clock } from './clock';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/**
 * Game days are per release wave (see domain/waves.ts). A wave is the UTC hour at which its game day `D`
 * starts, counted from midnight UTC of `D`: wave 12 runs from D 12:00 UTC to D+1 12:00 UTC, wave -2 from
 * D-1 22:00 UTC. Wave 12 is the default: players whose time zone isn't known yet, the admin panel's "today".
 */
export const DEFAULT_WAVE = 12;

/** YYYY-MM-DD of the UTC calendar day containing `at`. */
export const utcDate = (at: Date) => at.toISOString().slice(0, 10);

const parseDate = (isoDate: string) => Date.parse(`${isoDate}T00:00:00Z`);

/** YYYY-MM-DD of the game day of `wave` containing `at`. */
export const gameDate = (at: Date, wave = DEFAULT_WAVE) => utcDate(new Date(at.getTime() - wave * HOUR_MS));

/** Today's game date in `wave` by the context clock (tests move it). */
export const todayGame = (clock: Clock, wave = DEFAULT_WAVE) => gameDate(clock.now(), wave);

/** The instant game date `date` starts in `wave`. */
export const dateStart = (date: string, wave = DEFAULT_WAVE) => new Date(parseDate(date) + wave * HOUR_MS);

/** The instant the game day of `wave` containing `at` started. */
export const dayStart = (at: Date, wave = DEFAULT_WAVE) => dateStart(gameDate(at, wave), wave);

export const nextDayStart = (at: Date, wave = DEFAULT_WAVE) => new Date(dayStart(at, wave).getTime() + DAY_MS);

/** YYYY-MM of the game month containing `at` (the month of its game date). */
export const gameMonth = (at: Date, wave = DEFAULT_WAVE) => gameDate(at, wave).slice(0, 7);

/** YYYY-MM `n` months after `month`. */
export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/** Number of days in YYYY-MM. */
export const daysInMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/** The instant the game month containing `at` started in `wave`: the start of its 1st. */
export const monthStart = (at: Date, wave = DEFAULT_WAVE) => dateStart(`${gameMonth(at, wave)}-01`, wave);

export const nextMonthStart = (at: Date, wave = DEFAULT_WAVE) =>
  dateStart(`${addMonths(gameMonth(at, wave), 1)}-01`, wave);

export const addDays = (isoDate: string, days: number) => utcDate(new Date(parseDate(isoDate) + days * DAY_MS));

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export const daysBetween = (a: string, b: string) => Math.round((parseDate(b) - parseDate(a)) / DAY_MS);
